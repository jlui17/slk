// The chips of the Claude Code panel's box and what a press on them
// shows (session.js, session.css), in the t3 look. A chip that opens a
// menu ends in a chevron, 12 px, and the words a running session set at
// its start have none. A chip under the pointer has a ground and an
// edge, one with the keyboard's focus the blue ring. A press on a chip
// or on the box's round buttons goes one step further than the pointer
// over it, the same way, so a pressed control is never paler than one at
// rest. A choice shows on its chip at once, in the item's words, dim
// until slk draws the chip again or refuses; each chip has its own, and
// a refusal says what the option still is. The mode's chip is in the
// box only while the mode is not the one a session starts in with no
// choice of his: it comes and goes before the model's chip, which keeps
// its place as Send does, and both take a press at once after it; the
// chip that came takes one once it has rested. With an ask open and words
// typed the foot row's left says what Enter does with them. A box too
// narrow for its controls drops the chevrons first, and cuts a long
// model name at a word's end, as the picker's row does. The model's
// picker is flush with the box where the box is narrower than it; in a
// window too short for it whole its lists scroll and the speed's row
// stays whole at its foot, the lists' headings stay at its top, and an
// arrow stands at each edge that hides rows; a click on an arrow shows
// the next hidden row and chooses nothing. The mode's list is whole
// inside the picker, or in a window too short for that scrolls inside
// itself with its shapes and words in view. A menu over the chips under
// a narrow box covers
// the folder's line over them whole. The keyboard's bar on the speed's
// switch stands inside the half it marks. While a turn runs the key line
// says Enter queues, and an interrupt on its way with words typed is
// said at the left of the foot row; it is waited for 10 s. The parts are
// fixture/session
// (internal/ui's TestSessionPageFixtures). Every name is invented.
//
//   node tools/pagetest/session-chips.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { lookOf, stub, browser, check, done, sleep, fixture } from './lib.mjs';

const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const fx = (st, n) => read('session', st, `${n}.html`);
const OPEN = quiet('thread-state').match(/data-thread="([^"]*)"/)[1];

// state.team, when set, is another workspace that every part names.
const state = { name: 'following', session: null, outcomes: [], team: '' };
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel-box'].map((n) => [n, () => read('merged', 'thread', `${n}.html`)])),
  head: () => quiet('head'),
  thread: () => quiet('thread'),
  box: () => quiet('box'),
  pinned: () => fx(state.name, 'pinned'),
  'thread-state': () => fx(state.name, 'thread-state'),
  session: () => state.session ?? fx(state.name, 'session'),
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${id}" data-state="${st}">${why}</i>`).join('') + '</div>',
};
const s = await stub({
  part: (n) => (state.team ? parts[n]?.()?.replaceAll('data-team="T1"', `data-team="${state.team}"`) : parts[n]?.()),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
  },
});

const page = await browser({ width: 1440, height: 900 });
await page.open(s.url);
const { js } = page;
const { look } = await lookOf(page);
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
const show = async (name, session = null) => {
  state.name = name;
  state.session = session;
  s.push('head', 'thread', 'box', 'pinned', 'thread-state', 'session');
  await until(() => js(`(document.querySelector('#thread > .msgs')?.dataset.thread ?? '') === ${JSON.stringify(OPEN)} && !!document.querySelector('#session .sp-opts')`));
  await sleep(250);
};
const toThread = () => page.asReader('(slk.session.leave(), slk.pinnedList.leave(), slk.list.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)');
const intoPanel = async () => {
  await toThread();
  await page.key('l');
};
const panelShows = () => js("!!document.getElementById('session').getClientRects().length");
// prestartOf shows the panel of the thread before its first session, as
// the fixture name draws it, with the keys in it: s puts the cursor in
// the box, where his first message starts the session, and Esc takes it
// out to the panel's keys.
const prestartOf = async (name) => {
  if (await panelShows()) await page.asReader(`(slk.session.toggle(${JSON.stringify(OPEN)}), true)`);
  await show(name);
  await toThread();
  if (!(await panelShows())) await page.key('s');
  await until(() => js(`!!document.querySelector('#session .sp-opts .sp-opt')`));
  if (await js("document.activeElement === document.getElementById('session-box')")) await page.key('Escape');
};
const posts = (from) => s.posts.slice(from).filter((p) => /session/.test(p.type));
const menuOpen = () => js("(() => { const m = document.querySelector('.sp-menu'); return !m.hidden && !!m.getClientRects().length; })()");
// untilItemStill waits, on the page's clock, until a key on the
// keyboard's item would act (slk.keyStill), as a reader who reads the
// menu first; afterMenu until a key acts again after a menu closed.
const untilItemStill = () => until(() => js("(() => { const i = document.querySelector('.sp-menu .sp-oi.at'); return !!i && slk.keyStill(i, performance.now()); })()"));
const afterMenu = () => until(() => js('!slk.session.quiet()'));
const closeMenu = async () => {
  if (await menuOpen()) await page.key('Escape');
  await afterMenu();
};
const setBox = (text) => page.asReader(`(() => { const f = document.getElementById('session-box'); f.value = ${JSON.stringify(text)}; f.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
const narrow = (w) => js(`(frameEl.classList.add('session-sized'), document.getElementById('session').style.setProperty('--session-w', '${w}px'), true)`);
const wide = () => js("(frameEl.classList.remove('session-sized'), document.getElementById('session').style.removeProperty('--session-w'), true)");
const centre = (sel) => js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);

if (look !== 't3') {
  check('the slk look draws no session panel, so no chips', !(await js("!!document.querySelector('#session')?.getClientRects().length")));
  done();
}
await page.asReader("slk.pinned.view('thread')");
await page.timedPresses();

// asPlan is the part slk draws once the session runs in Plan: the mode's
// chip says so, and is no longer marked as the mode a session starts in
// (data-default), so the box shows it.
const FOLLOWING = fx('following', 'session');
const asPlan = (html, label) => html.replace('aria-label="Mode: Auto"', `aria-label="Mode: ${label}"`).replace('<b>Auto</b>', `<b>${label}</b>`).replace(' data-default="true"', '')
  .replace('data-option="mode" data-value="plan" aria-checked="false"', 'data-option="mode" data-value="plan" aria-checked="true"').replace('data-option="mode" data-value="auto" aria-checked="true"', 'data-option="mode" data-value="auto" aria-checked="false"');
const toasts = () => js("[...document.querySelectorAll('.toast')].map((t) => t.title || t.textContent).join(' | ')");

// ---------- A chip that opens says so ----------
// chipsNow is each chip as it is drawn: whether it opens a menu, the
// size of its chevron (null with none), and that the chevron is its last
// thing, after its words.
const chipsNow = () => js(`[...document.querySelectorAll('#session .sp-opt')].filter((e) => e.getClientRects().length).map((e) => { const c = e.querySelector('.sp-opens'), r = c?.getClientRects().length ? c.getBoundingClientRect() : null;
  return { option: e.dataset.option, opens: e.getAttribute('aria-haspopup') === 'menu', chevron: r ? [Math.round(r.width), Math.round(r.height)] : null,
    last: !!r && e.lastElementChild === c && [...e.querySelectorAll('b, .sp-also')].filter((x) => x.getClientRects().length).every((x) => x.getBoundingClientRect().right <= r.left + 0.5) }; })`);
const chevrons = (cs) => cs.map((c) => `${c.option} ${c.opens ? 'opens' : 'set'} ${c.chevron ? c.chevron.join('x') + (c.last ? ' last' : ' not last') : 'none'}`);
await show('following');
await intoPanel();
let cs = chevrons(await chipsNow());
check('a running session: the model\'s chip, which opens a menu, ends in a 12 px chevron after its words; the mode, the one a session starts in with no choice of his (Auto), has no chip; Where and Chrome, set at start, are plain words with no chevron',
  JSON.stringify(cs) === JSON.stringify(['model opens 12x12 last', 'where set none', 'chrome set none']), cs);
await show('following', asPlan(FOLLOWING, 'Plan'));
cs = chevrons(await chipsNow());
check('in another mode (Plan) the mode has its chip, which ends in the chevron as the model\'s does',
  JSON.stringify(cs) === JSON.stringify(['model opens 12x12 last', 'mode opens 12x12 last', 'where set none', 'chrome set none']), cs);
await show('stopped');
await intoPanel();
cs = chevrons(await chipsNow());
check('a stopped session: the model\'s chip, Where and Chrome all open, and each ends in the chevron (its mode, Auto, has no chip)',
  JSON.stringify(cs) === JSON.stringify(['model opens 12x12 last', 'where opens 12x12 last', 'chrome opens 12x12 last']), cs);

// ---------- Under the pointer, and with the keyboard's focus ----------
// drawnAs is how a control is drawn now: its edge, its ground as it
// shows over the box's card (a ground with some alpha laid on the card),
// its outline, and whether the keyboard's focus shows on it.
const drawnAs = (sel) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}), st = getComputedStyle(e);
  const c = document.createElement('canvas'); c.width = c.height = 1; const x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = getComputedStyle(document.querySelector('#session .sp-boxrow')).backgroundColor; x.fillRect(0, 0, 1, 1); x.fillStyle = st.backgroundColor; x.fillRect(0, 0, 1, 1);
  const probe = document.createElement('span'); probe.style.color = 'var(--line-strong)'; document.getElementById('session').append(probe); const strong = getComputedStyle(probe).color; probe.remove();
  return { edge: st.borderTopColor === strong ? 'strong' : st.borderTopColor === 'rgba(0, 0, 0, 0)' ? 'none' : st.borderTopColor, ground: [...x.getImageData(0, 0, 1, 1).data].slice(0, 3), outline: st.outlineStyle + ' ' + st.outlineWidth, focus: e.matches(':focus-visible') }; })()`);
const MODEL = '#session .sp-opt[data-option="model"]';
const MODE = '#session .sp-opt[data-option="mode"]';
await show('following');
await intoPanel();
await page.mouse(2, 2);
const chipRest = await drawnAs(MODEL);
await page.mouse(...(await centre(MODEL)));
const chipOver = await drawnAs(MODEL);
check('the pointer over a chip: it gets an edge (the strong line) and a ground, where at rest it has neither', chipRest.edge === 'none' && chipOver.edge === 'strong' && JSON.stringify(chipOver.ground) !== JSON.stringify(chipRest.ground), { chipRest, chipOver });
await page.shot('session-chips-pointer-over.png');
await page.mouse(2, 2);
await page.asReader(`(document.querySelector(${JSON.stringify(MODEL)}).focus(), true)`);
const chipFocus = await drawnAs(MODEL);
check('the keyboard\'s focus on a chip: the 2 px ring shows round it', chipFocus.focus && chipFocus.outline === 'solid 2px', chipFocus);
await page.shot('session-chips-focus.png');
await page.asReader('(document.activeElement?.blur?.(), true)');

// ---------- A press goes one step further than the pointer over it ----------
// pressLook is a control's ground at rest, under the pointer and under a
// press, and its name. The press is let go off the control, so it does
// nothing; let go on the sidebar, it takes the keys out of the panel.
const pressLook = async (sel) => {
  await page.mouse(2, 2);
  const is = await js(`document.querySelector(${JSON.stringify(sel)}).getAttribute('aria-label')`);
  const rest = (await drawnAs(sel)).ground;
  const [x, y] = await centre(sel);
  await page.mouse(x, y);
  const over = (await drawnAs(sel)).ground;
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  const pressed = (await drawnAs(sel)).ground;
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2, button: 'left', buttons: 1 });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 2, y: 2, button: 'left', clickCount: 1 });
  return { is, rest, over, pressed };
};
const light = (c) => c[0] + c[1] + c[2];
const far = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
// further: the pointer over it changes the ground, and a press changes
// it the same way (darker stays darker, lighter lighter) and more.
const further = (l) => far(l.over, l.rest) > 0 && Math.sign(light(l.pressed) - light(l.rest)) === Math.sign(light(l.over) - light(l.rest)) && far(l.pressed, l.rest) > far(l.over, l.rest);
const pressed = {};
const MODEL_SAYS = 'Model: Opus 5.6, High';
let from = s.posts.length;
await show('following');
await intoPanel();
await page.key('i');
await page.type('Check the logs first');
pressed.Send = await pressLook('#session .sp-send');
pressed['Model: Opus 5.6, High'] = await pressLook(MODEL);
await setBox('');
await show('working');
await intoPanel();
pressed.Interrupt = await pressLook('#session .sp-send');
await intoPanel();
await page.key('i');
await page.type('Check the logs first');
pressed.Queue = await pressLook('#session .sp-send');
const second = await pressLook('#session .sp-int');
await setBox('');
for (const [name, l] of [...Object.entries(pressed), ['Interrupt', second]]) {
  check(`${l === second ? 'the second Interrupt, beside Queue' : l === pressed[MODEL_SAYS] ? 'a chip' : name}: a press shows one step further than the pointer over it, the same way, so pressed it is not paler than at rest`, l.is === name && further(l), l);
}
check('those presses, let go off the control, sent nothing', !posts(from).length, posts(from));

// ---------- The mode's chip comes and goes ----------
// The mode has a chip in the box only while it is not the one a session
// starts in with no choice of his (slk marks that one, data-default):
// Auto has none and Plan has one, before the model's chip, so the
// model's chip and Send are where they were, with it and without it. A
// control that did not move takes a press at once; the chip that came is
// new, and takes one once it has rested (the still rule, page.js).
// ctls is the box's controls as they lie, left to right.
const SEND = '#session .sp-send';
const ctls = () => js(`[...document.querySelectorAll('#session .sp-ctls .sp-opt, #session .sp-ctls .sp-send')].filter((e) => e.getClientRects().length).map((e) => { const r = e.getBoundingClientRect(); return { is: e.dataset.option || 'send', says: e.querySelector('b')?.textContent ?? '', box: [r.left, r.top, r.right, r.bottom].map((x) => Math.round(10 * x) / 10) }; }).sort((a, b) => a.box[0] - b.box[0])`);
const modeShows = `!!document.querySelector('${MODE}')?.getClientRects().length`;
const PLAN = asPlan(FOLLOWING, 'Plan');
const others = (cs) => JSON.stringify(cs.filter((c) => c.is !== 'mode').map((c) => [c.is, c.box]));
// toMode has slk draw the session in Plan (the chip comes) or in Auto
// again (it goes), and gives the time of that change on the page's clock.
const toMode = async (plan) => {
  const changed = page.whenTrue(plan ? modeShows : `!(${modeShows})`);
  state.session = plan ? PLAN : null;
  s.push('session');
  return changed;
};
await show('following');
await intoPanel();
const atAuto = await ctls();
let changedAt = await toMode(true);
const atPlan = await ctls();
check('the mode a session starts in with no choice of his (Auto) has no chip in the box, only the model\'s chip and Send; in another mode (Plan) its chip is there, before the model\'s',
  atAuto.map((c) => c.is).join() === 'model,send' && atPlan.map((c) => `${c.is} ${c.says}`.trim()).join() === 'mode Plan,model Opus 5.6,send', { atAuto, atPlan });
check('the model\'s chip and Send did not move when the mode\'s chip came: each has the box it had', others(atPlan) === others(atAuto), { atAuto, atPlan });
await page.shot('session-chips-mode-chip.png');
page.refusedPress('a click on the mode\'s chip 100 ms after it came', { at: changedAt == null ? null : changedAt + 100 });
await page.mouse(...(await centre(MODE)), true);
await sleep(150);
const onNew = { open: await menuOpen(), says: await toasts() };
await page.click(MODE);
const onRested = { open: await menuOpen(), list: await js("document.querySelector('.sp-menu .sp-modes')?.hidden === false") };
// A chip whose list shows is marked open (aria-expanded: its ground and
// its edge): the model's while its picker is open, the mode's while the
// mode's list shows in it.
const marked = () => js(`[${JSON.stringify(MODE)}, ${JSON.stringify(MODEL)}].map((q) => document.querySelector(q)?.getAttribute('aria-expanded') === 'true')`);
const openMarks = { list: await marked() };
await page.key('Escape');
await sleep(150);
openMarks.closed = await marked();
await closeMenu();
await page.key('m');
await until(menuOpen);
openMarks.byM = await marked();
await closeMenu();
check('while the mode\'s list shows, the mode\'s chip is marked open as the model\'s is; with the picker open and the list hidden (m) the model\'s alone, and neither once it closed',
  JSON.stringify(openMarks) === JSON.stringify({ list: [true, true], closed: [false, false], byM: [false, true] }), openMarks);
check('a click on the mode\'s chip 100 ms after it came opens nothing and says the page moved; once it has rested a click on it opens the picker with the mode\'s list',
  changedAt != null && !onNew.open && onNew.says.includes('The page moved. Click again.') && onRested.open && onRested.list, { onNew, onRested });
// The chip goes and comes, twice: 100 ms after each, a click on the
// model's chip, then on Send with words typed. (The model's chip is
// itself changed for the still time after its picker closed:
// untilRested waits that out, so the press is judged by the mode's chip alone.)
const untilRested = (sel) => until(() => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && slk.keyStill(e, performance.now()); })()`));
const pressed100 = [];
for (const [name, sel] of [['the model\'s chip', MODEL], ['the model\'s chip', MODEL], ['Send', SEND], ['Send', SEND]]) {
  const plan = !(await js(modeShows));
  await untilRested(sel);
  if (sel === SEND) await setBox('Check the logs first');
  const was = await ctls();
  changedAt = await toMode(plan);
  const now = await ctls();
  from = s.posts.length;
  page.refusedPress(`a click on ${name} 100 ms after the mode's chip ${plan ? 'came' : 'went'}`, { at: changedAt == null ? null : changedAt + 100 });
  await page.mouse(...(await centre(sel)), true);
  await sleep(200);
  const did = sel === MODEL ? ((await menuOpen()) ? 'opens the picker' : 'nothing') : posts(from).map((p) => `${p.type} "${p.text}"`).join() || 'nothing';
  pressed100.push(`${name}, the chip ${plan ? 'came' : 'went'}, ${others(now) === others(was) ? 'nothing else moved' : 'something moved'}: ${did}`);
  if (sel === MODEL) await closeMenu();
  else {
    state.outcomes.push([posts(from)[0]?.id, 'done', '']);
    s.push('outcomes');
    await setBox('');
  }
}
check('a click on the model\'s chip or on Send 100 ms after the mode\'s chip came or went acts at once, since neither moved: the chip opens the picker and Send sends his words',
  pressed100.join(' | ') === ['the model\'s chip, the chip went, nothing else moved: opens the picker', 'the model\'s chip, the chip came, nothing else moved: opens the picker', 'Send, the chip went, nothing else moved: send-to-session "Check the logs first"', 'Send, the chip came, nothing else moved: send-to-session "Check the logs first"'].join(' | '), { pressed100, said: await toasts() });
// In the narrowest box the chips fold to make room for the mode's: Send
// is where it was, and the model's chip keeps its right edge.
if (await js(modeShows)) await toMode(false);
await narrow(360);
await sleep(200);
const narrowAuto = await ctls();
await toMode(true);
await sleep(200);
const narrowPlan = await ctls();
const boxEnds = await js("(() => { const b = document.querySelector('#session .sp-boxrow').getBoundingClientRect(); return [b.left, b.right]; })()");
await page.shot('session-chips-mode-chip-360.png');
await wide();
await toMode(false);
await sleep(200);
const edge = (cs, is) => cs.find((c) => c.is === is)?.box;
check('in a 360 px box too: when the mode\'s chip comes Send is where it was and the model\'s chip keeps its right edge, all three inside the box, none over the next',
  narrowPlan.map((c) => c.is).join() === 'mode,model,send' && JSON.stringify(edge(narrowPlan, 'send')) === JSON.stringify(edge(narrowAuto, 'send')) && edge(narrowPlan, 'model')[2] === edge(narrowAuto, 'model')[2]
  && narrowPlan.every((c, i) => c.box[0] >= boxEnds[0] - 0.5 && c.box[2] <= boxEnds[1] + 0.5 && (!i || c.box[0] >= narrowPlan[i - 1].box[2] - 0.5)), { narrowAuto, narrowPlan, boxEnds });

// ---------- A choice shows on its chip at once ----------
// chipSays is a chip's words as drawn, whether it shows a choice on its
// way (dim), the element, by a mark the check leaves on it, and the
// page's sign on it (sign: the pressed fill, where the turning arc is,
// whether the chevron and the chip's shape are drawn).
const chipSays = (sel) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); const was = e.dataset.was || ''; return { name: e.querySelector('b').textContent, also: [...e.querySelectorAll('.sp-also')].map((a) => a.dataset.option + ' ' + a.textContent + (a.querySelector('svg') ? ' with its shape' : '')),
  onItsWay: e.getAttribute('aria-busy') === 'true', shown: e.getClientRects().length > 0, dim: Number(getComputedStyle(e).opacity) < 1, was, sign: (() => { const arc = e.querySelector('svg.taken-arc')?.getBoundingClientRect(), o = e.querySelector('.sp-opens'), r = o?.getBoundingClientRect(), ico = e.querySelector('.sp-ico svg, .sp-mark svg');
    return { fill: e.classList.contains('taken'), arc: !arc ? '' : r && Math.abs(arc.left + arc.right - r.left - r.right) <= 2 && Math.abs(arc.top + arc.bottom - r.top - r.bottom) <= 2 ? 'chevron' : 'elsewhere', chevron: !!o && o.getClientRects().length > 0 && getComputedStyle(o.querySelector('path')).visibility !== 'hidden', shape: !ico || (ico.getClientRects().length > 0 && getComputedStyle(ico).visibility !== 'hidden') }; })() }; })()`);
const markChip = (sel) => js(`(document.querySelector(${JSON.stringify(sel)}).dataset.was = 'marked', true)`);
const itemSays = (option, value) => js(`document.querySelector('.sp-menu .sp-oi[data-option="${option}"][data-value="${value}"] .sp-oil').textContent`);
await show('following');
await intoPanel();
await markChip(MODE);
await page.key('p');
await untilItemStill();
await page.key('k');
const plan = await itemSays('mode', 'plan');
await untilItemStill();
from = s.posts.length;
await page.key('Enter');
let chip = await chipSays(MODE);
await sleep(200);
let sent = posts(from);
check('a mode chosen while the session runs in the default mode, which has no chip: before slk draws anything the mode\'s chip is in the box and says the choice, dim as what is on its way, the menu is closed, and one set-session-option went',
  plan === 'Plan' && chip.name === plan && chip.shown && chip.onItsWay && chip.dim && chip.was === 'marked' && !(await menuOpen()) && sent.length === 1 && sent[0].option === 'mode' && sent[0].value === 'plan', { plan, chip, sent });
check('the chip of a choice on its way carries the page\'s sign from the press on, the pressed fill and the turning arc, which stands in its chevron\'s place: its shape is still drawn',
  chip.shown && chip.sign.fill && chip.sign.arc === 'chevron' && !chip.sign.chevron && chip.sign.shape, { shown: chip.shown, ...chip.sign });
await page.shot('session-chips-choice-on-its-way.png');
// slk draws the transcript again, the options as before: the choice is
// still on its way.
state.session = FOLLOWING.replace('Worked for 12 s', 'Worked for 13 s');
s.push('session');
await until(() => js("document.getElementById('session').textContent.includes('Worked for 13 s')"));
chip = await chipSays(MODE);
check('slk draws the transcript again with the options as they were: the chip still shows the choice on its way', chip.name === plan && chip.onItsWay, chip);
state.session = asPlan(FOLLOWING, plan);
s.push('session');
await until(async () => !(await chipSays(MODE)).onItsWay);
chip = await chipSays(MODE);
check('slk draws the session in the mode chosen: the chip is slk\'s own, a new one, not dim, with no sign and its chevron back', chip.name === plan && !chip.onItsWay && !chip.dim && chip.was === '' && !chip.sign.fill && chip.sign.arc === '' && chip.sign.chevron, chip);
// A choice slk refuses: the chip goes back to what slk drew.
await closeMenu();
await intoPanel();
await page.key('p');
await untilItemStill();
await page.key('k');
await untilItemStill();
from = s.posts.length;
await page.key('Enter');
const tried = await chipSays(MODE);
await sleep(200);
sent = posts(from);
state.outcomes.push([sent[0]?.id, 'refused', 'Not now (an invented refusal).']);
s.push('outcomes');
await until(async () => !(await chipSays(MODE)).onItsWay);
chip = await chipSays(MODE);
const refusal = await js("[...document.querySelectorAll('.toast')].map((t) => t.title || t.textContent).join(' | ')");
check('a choice slk refuses: the chip showed it on its way, then says what slk drew again, not dim, and the refusal says why', tried.onItsWay && tried.name !== plan && chip.name === plan && !chip.onItsWay && refusal.includes('Not now (an invented refusal).'), { tried, chip, refusal });
// Where, under the box, on a stopped session: the same, and a refusal
// leaves slk's chip there.
const WHERE = '#session .sp-opt[data-option="where"]';
await show('stopped');
await intoPanel();
await page.key('W');
await untilItemStill();
await page.key('j');
await untilItemStill();
from = s.posts.length;
await page.key('Enter');
const whereTried = await chipSays(WHERE);
await sleep(200);
sent = posts(from);
state.outcomes.push([sent[0]?.id, 'refused', 'Not there (an invented refusal).']);
s.push('outcomes');
await until(async () => !(await js(`document.querySelector(${JSON.stringify(WHERE)})?.getAttribute('aria-busy')`)));
await sleep(150);
const whereBack = await js(`(() => { const e = document.querySelector(${JSON.stringify(WHERE)}); return e && e.getClientRects().length ? { name: e.querySelector('b').textContent, onItsWay: e.getAttribute('aria-busy') === 'true', chrome: !!document.querySelector('#session .sp-opt[data-option="chrome"]')?.getClientRects().length } : null; })()`);
check('where it runs chosen on a stopped session: the chip under the box says the choice at once, on its way; slk refuses, and the chip is there again with what slk drew, Chrome beside it',
  whereTried.name === 'In a new worktree' && whereTried.onItsWay && sent.length === 1 && sent[0].option === 'where' && !!whereBack && whereBack.name === 'In the folder' && !whereBack.onItsWay && whereBack.chrome, { whereTried, whereBack, sent });
await closeMenu();
// The effort, in the model's chip: its word after the name.
await show('following');
await intoPanel();
await page.key('m');
await page.key('ArrowRight');
await untilItemStill();
await page.key('j');
const effort = await itemSays('effort', 'xhigh');
await untilItemStill();
from = s.posts.length;
await page.key('Enter');
chip = await chipSays(MODEL);
await sleep(200);
sent = posts(from);
check('an effort chosen: the model\'s chip says it after the name at once, on its way', chip.name === 'Opus 5.6' && JSON.stringify(chip.also) === JSON.stringify([`effort ${effort}`]) && chip.onItsWay && sent.length === 1 && sent[0].option === 'effort' && sent[0].value === 'xhigh', { effort, chip, sent });
// Fast, before a start: its word and its bolt after the effort.
await prestartOf('fast-off');
await page.key('m');
await page.key('ArrowRight');
await page.key('ArrowRight');
await untilItemStill();
await page.key('j');
await untilItemStill();
from = s.posts.length;
await page.key('Enter');
chip = await chipSays(MODEL);
await sleep(200);
sent = posts(from);
check('Fast chosen before a start: the model\'s chip says Fast with its bolt after the effort at once, on its way', JSON.stringify(chip.also) === JSON.stringify(['effort High', 'fast Fast with its shape']) && chip.onItsWay && sent.length === 1 && sent[0].option === 'fast' && sent[0].value === 'on', { chip, sent });
await page.shot('session-chips-fast-on-its-way.png');
await closeMenu();

// ---------- What Enter does with words typed under an ask ----------
// does is the note at the left of the box's foot row: its key and words,
// that it is left of the chips inside the box under the field, and the
// title of the box's button.
const does = () => js(`(() => { const d = document.querySelector('#session .sp-does'), title = document.querySelector('#session .sp-send').title; if (!d || !d.getClientRects().length) return { says: '', title };
  const r = d.getBoundingClientRect(), c = document.querySelector('#session .sp-ctls').getBoundingClientRect(), box = document.querySelector('#session .sp-boxrow').getBoundingClientRect(), f = document.getElementById('session-box').getBoundingClientRect();
  return { says: [...d.childNodes].map((n) => n.textContent.trim()).join(' '), cap: d.querySelector('kbd')?.textContent || '', left: r.right <= c.left + 0.5, inBox: r.left >= box.left && r.right <= box.right && r.bottom <= box.bottom && r.top >= f.bottom - 0.5, title,
    line: [...document.querySelectorAll('#hints > *')].map((h) => h.textContent.trim()) }; })()`);
await show('asks');
await intoPanel();
const asksEmpty = await does();
await page.key('i');
await page.type('Check the logs first');
const asksTyped = await does();
check('an ask is open and words are typed: the left of the box\'s foot row says what Enter does with them, "↵ Deny with these words", the words of the key line\'s hint and of the button\'s title; with nothing typed it says nothing',
  asksEmpty.says === '' && asksTyped.says === '↵ Deny with these words' && asksTyped.cap === '↵' && asksTyped.left && asksTyped.inBox && asksTyped.title === 'Deny with these words (↵)' && asksTyped.line.includes(asksTyped.says), { asksEmpty, asksTyped });
await page.shot('session-chips-denies.png');
await setBox('');
await page.key('Escape');
await show('following');
await intoPanel();
await page.key('i');
await page.type('Check the logs first');
const sendTyped = await does();
check('with no ask open the row says no such thing: the arrow sends', sendTyped.says === '' && sendTyped.title === 'Send (↵)', sendTyped);
await setBox('');
await page.key('Escape');

// ---------- A box too narrow for its controls ----------
// fold is what the box's chips still say: the fold's step, the chevrons
// drawn, the effort's word, the mode's name, and that all is inside the
// box, none over the next.
const fold = () => js(`(() => { const row = document.querySelector('#session .sp-ctls'), on = (sel) => [...row.querySelectorAll(sel)].filter((e) => e.getClientRects().length && e.getBoundingClientRect().width > 0).length;
  const box = document.querySelector('#session .sp-boxrow').getBoundingClientRect(), all = [...row.querySelectorAll('.sp-opt, .sp-send, .sp-int')].filter((e) => e.getClientRects().length).map((e) => e.getBoundingClientRect()).sort((a, b) => a.left - b.left);
  return { step: Number(row.dataset.tight), chevrons: on('.sp-opens'), effort: on('.sp-also[data-option="effort"]'), mode: on('.sp-opt[data-option="mode"] b'), inside: all.every((r) => r.left >= box.left - 0.5 && r.right <= box.right + 0.5) && all.slice(1).every((r, i) => r.left >= all[i].right - 0.5),
    name: row.querySelector('.sp-opt[data-option="model"] b').textContent, cut: (() => { const b = row.querySelector('.sp-opt[data-option="model"] b'); return b.scrollWidth > b.clientWidth; })() }; })()`);
await show('bypass-running');
await intoPanel();
const folds = [];
for (let w = 520; w >= 360; w -= 8) {
  await narrow(w);
  await sleep(120);
  folds.push({ w, ...(await fold()) });
}
await wide();
await sleep(120);
check('a box that narrows folds its chips a step at a time, the chevrons first: at the widest both show; some width shows no chevron and still the effort\'s word; no width shows a chevron without the effort\'s word or the mode\'s name; the controls stay inside the box, none over the next',
  folds[0].step === 0 && folds[0].chevrons === 2 && folds.some((f) => f.chevrons === 0 && f.effort === 1 && f.mode === 1) && folds.every((f) => (f.chevrons === 0 || (f.effort === 1 && f.mode === 1)) && f.inside) && folds.at(-1).step > 1,
  folds.map((f) => `${f.w}: step ${f.step}, ${f.chevrons} chevrons, effort ${f.effort}, mode ${f.mode}${f.inside ? '' : ', outside the box or over the next'}`));
// A long model name, at the narrowest panel with two buttons: cut at a
// word's end, with an ellipsis, as the box's hint is.
const WHOLE = 'Opus 5.6 (1M context, research preview build)';
await show('working', fx('working', 'session').replaceAll('Opus 5.6', WHOLE));
await intoPanel();
await narrow(360);
await sleep(200);
await page.key('i');
await page.type('Check the logs first');
await sleep(150);
const cutName = await fold();
const kept = cutName.name.replace(/…$/, '');
check('a model name too long for the narrowest box with Queue and Interrupt in it: the chip cuts it at a word\'s end with an ellipsis, never inside a word, and the controls stay inside the box',
  cutName.step === 4 && cutName.name.endsWith('…') && kept.length > 0 && WHOLE.startsWith(kept) && /^[ ,]/.test(WHOLE.slice(kept.length)) && !cutName.cut && cutName.inside, { cutName, kept });
await page.shot('session-chips-long-name-360.png');
await setBox('');
await page.key('Escape');
await wide();
await sleep(200);
const wholeName = await fold();
check('wide again, the chip says the name whole, with the effort\'s word beside it (the session\'s mode, Auto, has no chip)', wholeName.name === WHOLE && !wholeName.cut && wholeName.effort === 1 && wholeName.mode === 0 && wholeName.inside, wholeName);

// ---------- The model's picker and the box's edges ----------
// lies is the open picker beside the box: its width, the box's, and how
// far its two edges are from the box's.
const lies = () => js(`(() => { const m = document.querySelector('.sp-menu').getBoundingClientRect(), box = document.querySelector('#session .sp-boxrow').getBoundingClientRect();
  return { width: Math.round(m.width), box: Math.round(box.width), left: Math.round(10 * (m.left - box.left)) / 10, right: Math.round(10 * (box.right - m.right)) / 10 }; })()`);
const lay = {};
for (const [w, h] of [[1440, 900], [760, 900], [960, 600]]) {
  await page.size(w, h);
  await show('following');
  await intoPanel();
  await page.key('m');
  await until(menuOpen);
  lay[`${w}x${h}`] = await lies();
  if (w === 760) await page.shot('session-chips-picker-760.png');
  await closeMenu();
}
await page.size(1440, 900);
check('the model\'s picker in a box narrower than its 552 px (1440 and 760 wide) is the box\'s width, flush with both its edges; in a wider box (960x600) it is 552 px, its right edge at the box\'s',
  ['1440x900', '760x900'].every((k) => lay[k].box < 552 && lay[k].width === lay[k].box && Math.abs(lay[k].left) <= 0.5 && Math.abs(lay[k].right) <= 0.5) && lay['960x600'].box > 552 && lay['960x600'].width === 552 && Math.abs(lay['960x600'].right) <= 0.5, lay);

// A long model name in the picker's own row: cut as the chip's is.
await show('following', FOLLOWING.replaceAll('Opus 5.6', WHOLE));
await intoPanel();
await page.key('m');
await until(menuOpen);
const rowName = await js(`(() => { const row = document.querySelector('.sp-menu .sp-oi[data-option="model"][aria-checked="true"]'), l = row.querySelector('.sp-oil'); return { says: l.textContent, cut: l.scrollWidth > l.clientWidth, title: row.title }; })()`);
const rowKept = rowName.says.replace(/…$/, '');
check('that long name in the picker\'s row: cut at a word\'s end with an ellipsis, never inside a word, and the row\'s title says it whole',
  rowName.says.endsWith('…') && rowKept.length > 0 && WHOLE.startsWith(rowKept) && /^[ ,]/.test(WHOLE.slice(rowKept.length)) && !rowName.cut && rowName.title === WHOLE, { rowName, rowKept });
await closeMenu();

// ---------- The picker in a window too short for it whole ----------
// arrows is, of a list that scrolls (a menu, or one list of the model's
// picker), the arrow drawn at each edge (none where no row hides there)
// and whether the keyboard's row a, when it is in that list, is clear of
// both between the list's heading and its foot.
const arrows = `(l, under, foot, a) => { const b = getComputedStyle(l, '::before'), f = getComputedStyle(l, '::after'), say = (st) => (st.content === 'none' ? '' : st.content.replace(/"/g, '')), tall = parseFloat(b.height) || 16;
  return { above: say(b), below: say(f), hidAbove: l.scrollTop > 1, hidBelow: l.scrollHeight - l.clientHeight - l.scrollTop > 1, clear: !a || (a.top >= under + (say(b) ? tall : 0) - 0.5 && a.bottom <= foot - (say(f) ? tall : 0) + 0.5) }; }`;
// shortPicker is the open picker: that it is whole in the window with
// the speed's row whole at its foot, where the keyboard's row is, and of
// each of its two lists its heading's place under the list's top, how far
// it scrolled and its arrows.
const shortPicker = () => js(`(() => { const m = document.querySelector('.sp-menu'), r = m.getBoundingClientRect(), sp = m.querySelector('.sp-mc:nth-of-type(n+3)').getBoundingClientRect(), at = m.querySelector('.sp-oi.at'), a = at.getBoundingClientRect();
  const lists = [...m.querySelectorAll('.sp-mc:nth-of-type(-n+2)')].map((l) => { const h = l.querySelector('.sp-ml'), hr = h.getBoundingClientRect();
    return { name: h.textContent, head: Math.round(hr.top - l.getBoundingClientRect().top), scrolls: l.scrollHeight > l.clientHeight + 1, scrolled: Math.round(l.scrollTop), ...(${arrows})(l, hr.bottom, sp.top, l.contains(at) ? a : null) }; });
  const under = Math.max(...[...m.querySelectorAll('.sp-mc:nth-of-type(-n+2) .sp-ml')].map((h) => h.getBoundingClientRect().bottom));
  return { inWindow: r.top >= 0 && r.bottom <= innerHeight && m.scrollHeight <= m.clientHeight + 1, speed: sp.top >= r.top - 0.5 && Math.abs(r.bottom - sp.bottom) <= 1.5 ? 'whole at the foot' : 'cut or not at the foot',
    at: at.dataset.option + ' ' + at.dataset.value + (a.top >= under - 0.5 && a.bottom <= sp.top + 0.5 ? ' whole' : ' cut'), model: lists[0], effort: lists[1] }; })()`);
// 960x420: under the search field the five efforts are too many for the
// room and the four models fit.
await page.size(960, 420);
await prestartOf('fast-on');
await page.key('m');
await until(menuOpen);
const shortAt = [await shortPicker()];
await page.key('ArrowRight');
await page.key('j');
await page.key('j');
shortAt.push(await shortPicker());
await page.key('j');
shortAt.push(await shortPicker());
await page.shot('session-chips-picker-short-window.png');
check('the model\'s picker in a 960x420 window is whole in it, the speed\'s row whole at its foot all the while: the keyboard\'s row is whole between the headings and it on the model list\'s last row, on the effort list\'s last and, round to its first, on its first',
  shortAt.map((x) => `${x.inWindow} ${x.speed} ${x.at}`).join(' | ') === [['model', 'default'], ['effort', 'max'], ['effort', 'low']].map(([o, v]) => `true whole at the foot ${o} ${v} whole`).join(' | '), shortAt);
check('there the headings Model and Effort stay at the top of their lists, under the search field, and the list too long for the room scrolls on its own under its heading: the effort\'s scrolled for Max and came back for its first row, the models\', which fits, never moved',
  shortAt.every((x) => x.model.name === 'Model' && x.effort.name === 'Effort' && x.model.head === 4 && x.effort.head === 4 && x.effort.scrolls && !x.model.scrolls && x.model.scrolled === 0) && shortAt[1].effort.scrolled > 8 && shortAt[0].effort.scrolled === 0 && shortAt[2].effort.scrolled === 0, shortAt);
check('and an edge of a list that hides rows says so with a small arrow, the keyboard\'s row clear of it: under the effort\'s list an arrow down while Max is hidden, an arrow up and none down with the keyboard on Max, an arrow down and none up back on the first row, and none ever on the models\' list',
  shortAt.every((x) => [x.model, x.effort].every((l) => (l.above === '▴') === l.hidAbove && (l.below === '▾') === l.hidBelow && l.clear) && x.model.above === '' && x.model.below === '')
    && shortAt[0].effort.below === '▾' && shortAt[0].effort.above === '' && shortAt[1].effort.above === '▴' && shortAt[1].effort.below === '' && shortAt[2].effort.above === '' && shortAt[2].effort.below === '▾', shortAt);
await closeMenu();
await page.size(1440, 900);

// ---------- A menu over the two lines under a narrow box ----------
// Under a 360 px box the folder has a line of its own over Where and
// Chrome: a menu over those chips covers that line whole, or none of it.
const overFolder = async (key) => {
  await page.key(key);
  await until(menuOpen);
  const o = await js(`(() => { const m = document.querySelector('.sp-menu').getBoundingClientRect(), f = document.querySelector('#session .sp-in').getBoundingClientRect(), c = document.querySelector('#session .sp-places').getBoundingClientRect();
    return { twoLines: f.bottom <= c.top + 0.5, covers: Math.round(10 * (m.bottom - f.top)) / 10, ofLine: Math.round(10 * f.height) / 10 }; })()`);
  await closeMenu();
  return o;
};
await show('stopped');
await intoPanel();
await narrow(360);
await sleep(200);
const under = { Where: await overFolder('W'), Chrome: await overFolder('b') };
await wide();
check('under a 360 px box the folder is on a line of its own over Where and Chrome, and the menu of each covers that line whole, not through its letters',
  Object.values(under).every((o) => o.twoLines && (o.covers >= o.ofLine - 0.5 || o.covers <= 0.5)), under);

// The mode's list in a short window: whole inside the picker while the
// picker has room for it over its foot (960x380); in a shorter one
// (960x320) it scrolls inside itself and shows its end, the shapes and
// the words under them whole. The picker never cuts it.
const modeList = () => js(`(() => { const m = document.querySelector('.sp-menu'), l = m.querySelector('.sp-modes'); if (!l) return {}; const r = m.getBoundingClientRect(), lr = l.getBoundingClientRect();
  const inView = (e) => { const q = e.getBoundingClientRect(); return q.top >= lr.top - 0.5 && q.bottom <= lr.bottom + 0.5; };
  return { picker: r.top >= 0 && r.bottom <= innerHeight, inside: lr.top >= r.top && lr.bottom <= r.bottom && lr.left >= r.left && lr.right <= r.right, scrolls: l.scrollHeight > l.clientHeight + 1,
    shapes: [...l.querySelectorAll('.sp-oi')].every(inView), words: inView(l.querySelector('.sp-msay')), heading: inView(l.querySelector('.sp-ml')), at: l.querySelector('.sp-oi.at')?.dataset.value || '' }; })()`);
const shortModes = {};
for (const h of [380, 320]) {
  await page.size(960, h);
  await show('stopped');
  await intoPanel();
  await page.key('p');
  await until(menuOpen);
  shortModes[h] = [await modeList()];
  await page.key('j');
  shortModes[h].push(await modeList());
  await page.shot(`session-chips-mode-list-960x${h}.png`);
  await closeMenu();
}
check('the mode\'s list in a 960x380 window is whole inside the picker: its heading, its five shapes and the words under them, with the keyboard on Auto and on Bypass permissions',
  shortModes[380].every((x) => x.picker && x.inside && !x.scrolls && x.shapes && x.words && x.heading) && shortModes[380].map((x) => x.at).join() === 'auto,bypassPermissions', shortModes[380]);
check('in a 960x320 window, too short for the list whole, it is inside the picker still and scrolls inside itself, to its shapes and words: the five shapes and the words under them are whole in view, with the keyboard on Auto and on Bypass permissions',
  shortModes[320].every((x) => x.picker && x.inside && x.scrolls && x.shapes && x.words) && shortModes[320].map((x) => x.at).join() === 'auto,bypassPermissions', shortModes[320]);
await closeMenu();
await page.size(1440, 900);

// ---------- The keyboard on the speed's switch ----------
await prestartOf('fast-on');
await page.key('m');
await page.key('ArrowRight');
await page.key('ArrowRight');
const onSwitch = await js(`(() => { const at = document.querySelector('.sp-menu .sp-oi.at'), st = getComputedStyle(at); return { at: at.dataset.option + ' ' + at.dataset.value, bar: st.backgroundPositionX.split(',')[0].trim(), wide: st.backgroundSize.split(',')[0].trim().split(' ')[0] }; })()`);
check('the keyboard on the speed\'s switch: its bar stands 3 px inside the half it marks, not on the line between the halves', onSwitch.at === 'fast on' && onSwitch.bar === '3px' && onSwitch.wide === '3px', onSwitch);
await closeMenu();

// ---------- The picker's foot and the mode's row ----------
// The foot is one line: the speed's noun and its switch at the left, the
// mode's button at the right, and the speed's line under the switch,
// never under the button. A name too long for the room beside the switch
// is said by its shape alone, never by a first word of it ("Accept" on a
// button at a popup's foot reads as the button that confirms it), and
// whole in the button's title and aria-label. The mode's row is drawn as the speed's
// switch is: five equal parts with the switch's edge, the session's mode
// with the switch's check and fill, the keyboard's part with the ground
// and the bar of the keyboard's row in the lists.
// asMode is slk's drawing with value as the mode its list marks.
const asMode = (html, value) => html.replace('data-option="mode" data-value="auto" aria-checked="true"', 'data-option="mode" data-value="auto" aria-checked="false"').replace(`data-option="mode" data-value="${value}" aria-checked="false"`, `data-option="mode" data-value="${value}" aria-checked="true"`);
const FAST = fx('fast-on', 'session');
const NAMES = { default: 'Ask first', acceptEdits: 'Accept edits', plan: 'Plan', auto: 'Auto', bypassPermissions: 'Bypass permissions' };
// footLies is the foot as it lies: the boxes ([left, top, right,
// bottom]) of the foot, the switch's parts, the speed's line and the
// mode's button, the corners of the switch's two ends, and what the
// button shows and says.
const footLies = () => js(`(() => { const m = document.querySelector('.sp-menu'), b = m.querySelector('.sp-mode'), f = b.parentElement, n = (x) => Math.round(10 * x) / 10, cs = (e) => getComputedStyle(e);
  const box = (e) => { const r = e.getBoundingClientRect(); return [n(r.left), n(r.top), n(r.right), n(r.bottom)]; };
  const parts = [...f.querySelectorAll('.sp-oi, .sp-ox')], line = [...f.querySelectorAll('.sp-oln')].find((e) => e.getClientRects().length);
  const probe = document.createElement('span'); probe.style.color = 'var(--line-strong)'; document.body.append(probe); const strong = cs(probe).color; probe.remove();
  return { picker: n(m.getBoundingClientRect().width), foot: box(f), tall: n(f.getBoundingClientRect().height), button: box(b), parts: parts.map(box), line: line ? box(line) : null, lineWhole: !line || line.scrollWidth <= line.clientWidth, fits: f.scrollWidth <= f.clientWidth,
    ends: [cs(parts[0]).borderTopLeftRadius, cs(parts[0]).borderBottomLeftRadius, cs(parts.at(-1)).borderTopRightRadius, cs(parts.at(-1)).borderBottomRightRadius],
    says: b.innerText.trim(), title: b.title, label: b.getAttribute('aria-label'), shape: !!b.querySelector('.sp-ois svg')?.getClientRects().length, chevron: !!b.querySelector(':scope > svg.i')?.getClientRects().length,
    edge: [cs(b).borderTopWidth, cs(b).borderTopStyle, cs(b).borderTopColor === strong ? 'strong' : cs(b).borderTopColor].join(' ') }; })()`);
const foots = {};
for (const w of [1440, 1100, 760]) {
  await page.size(w, 900);
  await prestartOf('fast-on');
  await intoPanel();
  await page.key('m');
  await until(menuOpen);
  foots[w] = {};
  for (const [value, name] of Object.entries(NAMES)) {
    state.session = asMode(FAST, value);
    s.push('session');
    await until(() => js(`document.querySelector('.sp-menu .sp-mode')?.getAttribute('aria-label') === ${JSON.stringify(`Mode: ${name}`)}`));
    foots[w][value] = await footLies();
    if (w !== 1440 && value !== 'plan' && value !== 'auto') await page.shot(`session-chips-foot-${value}-${w}.png`);
  }
  state.session = null;
  s.push('session');
  await until(() => js(`document.querySelector('.sp-menu .sp-mode')?.getAttribute('aria-label') === 'Mode: Auto'`));
  await closeMenu();
}
await page.size(1440, 900);
const midOf = (b) => (b[1] + b[3]) / 2;
const everyFoot = (ok) => Object.entries(foots).flatMap(([w, by]) => Object.entries(by).filter(([value, f]) => !ok(f, NAMES[value])).map(([value, f]) => ({ w, value, ...f })));
let wrong = everyFoot((f) => f.ends.every((r) => r === '8px') && f.parts.length === 2 && Math.abs(f.parts[1][0] - f.parts[0][2] + 1) <= 0.5);
check('the speed\'s switch has one corner at its two ends, 8 px, Standard\'s left and Fast\'s right, and its parts share one line between them, with the mode\'s button in the foot: at 1440, 1100 and 760, whatever the mode', !wrong.length, wrong.map((f) => [f.w, f.value, f.ends, f.parts]));
wrong = everyFoot((f) => f.fits && Math.abs(midOf(f.button) - midOf(f.parts[0])) <= 0.5 && Math.abs(f.button[2] - (f.foot[2] - 12)) <= 0.5 && f.button[0] >= f.parts[1][2] + 6);
check('the mode\'s button stands on the switch\'s line at the foot\'s right end, 12 px inside it and clear of the switch, for every mode\'s name at 1440, 1100 and 760: the foot is one line', !wrong.length, wrong.map((f) => [f.w, f.value, f.says, f.fits, f.button, f.parts, f.foot]));
wrong = everyFoot((f) => !!f.line && f.lineWhole && f.line[1] >= f.parts[0][3] && Math.abs(f.line[0] - (f.foot[0] + 12)) <= 0.5 && f.line[2] <= f.button[0] + 0.5);
check('the speed\'s line is whole under the switch, from the foot\'s left edge, and ends before the mode\'s button: no word of it stands under the button, at any of those widths and names', !wrong.length, wrong.map((f) => [f.w, f.value, f.line, f.lineWhole, f.button]));
wrong = everyFoot((f, name) => f.title === name && f.label === `Mode: ${name}` && f.shape && f.chevron && [name, ''].includes(f.says));
const footSays = Object.fromEntries(Object.entries(foots).map(([w, by]) => [w, Object.values(by).map((f) => f.says)]));
check('the button says the mode by its shape, its name and a chevron: the name whole where it fits beside the switch (every name at 1440 and at 760, "Plan" and "Auto" at 1100), and where it does not, its shape and the chevron alone ("Ask first", "Accept edits" and "Bypass permissions" at 1100), never a first word of the name; its title and its aria-label say the name whole at every width',
  !wrong.length && [1440, 760].every((w) => JSON.stringify(footSays[w]) === JSON.stringify(Object.values(NAMES))) && JSON.stringify(footSays[1100]) === JSON.stringify(['', '', 'Plan', 'Auto', '']), { footSays, wrong: wrong.map((f) => [f.w, f.value, f.says, f.title, f.label]) });
const footTall = Object.fromEntries(Object.entries(foots).map(([w, by]) => [w, [...new Set(Object.values(by).map((f) => f.tall))]]));
check('the foot is one height at a width whatever the mode\'s name', Object.values(footTall).every((t) => t.length === 1), { footTall, picker: Object.fromEntries(Object.entries(foots).map(([w, by]) => [w, by.auto.picker])) });
check('the mode\'s button has an edge at rest, the strong line, 1 px, as a chip has under the pointer', Object.values(foots).every((by) => Object.values(by).every((f) => f.edge === '1px solid strong')), Object.fromEntries(Object.entries(foots).map(([w, by]) => [w, by.auto.edge])));
// The narrowest window (480 px: the picker is 244 px wide) has no room on
// the foot's line for the speed's noun, the switch and the button, even
// with the button at its shape alone: there the noun goes, and the
// switch, or what a running session's speed is set to, and the button
// are whole on the one line.
// footWhole is the foot's pieces that are not whole: one whose words end
// past the foot's inner edge, are cut short, or lie under the button.
const footWhole = () => js(`(() => { const m = document.querySelector('.sp-menu'), b = m.querySelector('.sp-mode'), f = b.parentElement, n = (x) => Math.round(10 * x) / 10;
  const words = (e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); };
  const fr = f.getBoundingClientRect(), br = b.getBoundingClientRect(), shown = (e) => !!e?.getClientRects().length;
  const pieces = [...f.querySelectorAll('.sp-oi, .sp-ox, .sp-oset > *, .sp-oln')].filter(shown);
  return { picker: n(m.getBoundingClientRect().width), foot: [n(fr.left), n(fr.right)], button: [n(br.left), n(br.right)], line: Math.abs((br.top + br.bottom) / 2 - (pieces[0].getBoundingClientRect().top + pieces[0].getBoundingClientRect().bottom) / 2) <= 0.5,
    says: b.innerText.trim(), title: b.title, label: b.getAttribute('aria-label'), shape: shown(b.querySelector('.sp-ois svg')), chevron: shown(b.querySelector(':scope > svg.i')), noun: shown(f.querySelector(':scope > .sp-ml')),
    pieces: pieces.map((e) => e.textContent.trim()),
    cut: pieces.filter((e) => { const w = words(e); return w.right > fr.right - 12 + 0.5 || e.scrollWidth > e.clientWidth + 0.5 || (w.right > br.left + 0.5 && w.top < br.bottom && w.bottom > br.top); }).map((e) => e.textContent.trim()) }; })()`);
const wholeFoot = (f, name) => Math.abs(f.button[1] - (f.foot[1] - 12)) <= 0.5 && !f.cut.length && f.shape && f.chevron && ['', name].includes(f.says) && f.title === name && f.label === `Mode: ${name}`;
await page.size(480, 900);
await prestartOf('fast-on');
await intoPanel();
await page.key('m');
await until(menuOpen);
const foot480 = {};
for (const [value, name] of Object.entries(NAMES)) {
  state.session = asMode(FAST, value);
  s.push('session');
  await until(() => js(`document.querySelector('.sp-menu .sp-mode')?.getAttribute('aria-label') === ${JSON.stringify(`Mode: ${name}`)}`));
  foot480[value] = await footWhole();
  if (value === 'auto' || value === 'bypassPermissions') await page.shot(`session-chips-foot-${value}-480.png`);
}
state.session = null;
s.push('session');
await until(() => js(`document.querySelector('.sp-menu .sp-mode')?.getAttribute('aria-label') === 'Mode: Auto'`));
await closeMenu();
wrong = Object.entries(foot480).filter(([value, f]) => !wholeFoot(f, NAMES[value]) || !f.line || f.says !== '' || f.noun || f.pieces.join(' ') !== 'Standard Fast Faster answers, at a higher price.').map(([value, f]) => ({ value, ...f }));
check('in a 480 px window (the picker is 244 px wide) the mode\'s button is whole in the foot, on the switch\'s line and 12 px inside the foot\'s right edge, for every mode: it says the mode by its shape and a chevron, the name whole in its title and aria-label; the speed\'s noun gives its room, and the switch and the speed\'s line are whole',
  !wrong.length && Object.keys(foot480).length === 5, wrong.length ? wrong : foot480.bypassPermissions);
// What a running session's speed is set to has its words whole beside
// the button at every width: the button folds for them as for the
// switch, and in the narrowest window "set at start" goes under the name.
const setFoot = {};
for (const w of [480, 1100]) {
  await page.size(w, 900);
  for (const name of ['fast-running', 'fast-unavailable', 'following']) {
    await show(name);
    await intoPanel();
    await page.key('m');
    await until(menuOpen);
    setFoot[`${name} ${w}`] = await footWhole();
    if (name === 'fast-unavailable') await page.shot(`session-chips-foot-set-${w}.png`);
    await closeMenu();
  }
}
wrong = Object.entries(setFoot).filter(([, f]) => !wholeFoot(f, 'Auto')).map(([name, f]) => ({ name, ...f }));
check('beside a running session the button and what the speed is set to are whole on the foot, at 480 and at 1100: "Fast set at start", "Fast unavailable set at start" with its line, and the switch of a model with no fast mode; no word of them is cut short or lies under the button',
  !wrong.length && Object.keys(setFoot).length === 6, wrong.length ? wrong : Object.fromEntries(Object.entries(setFoot).map(([name, f]) => [name, [f.says, f.noun, f.pieces.join(' / '), f.button, f.foot]])));
await page.size(1440, 900);
await prestartOf('fast-on');

// cellsNow is the mode's row, a part each: its ground and what is drawn
// on it (the keyboard's bar: its size and where it stands), whether it
// has a ring, its edge, where its check is, how wide it is, and how wide
// its name is drawn beside its shape (0: the shape alone). groundsNow is
// what the row is held to: the speed's switch's chosen part and its
// other, a list's row at rest, and the lists' row with the keyboard.
const cellsNow = () => js(`[...document.querySelectorAll('.sp-menu .sp-modes .sp-oi')].map((i) => { const c = getComputedStyle(i), b = getComputedStyle(i, '::before'), a = getComputedStyle(i, '::after'), r = i.getBoundingClientRect();
  const shown = (p) => p.display !== 'none' && p.content.replace(/"/g, '') === '✓';
  return { value: i.dataset.value, at: i.classList.contains('at'), ground: c.backgroundColor, image: c.backgroundImage, bar: c.backgroundImage === 'none' ? '' : c.backgroundSize.split(',')[0].trim() + ' at ' + c.backgroundPosition.split(',')[0].trim(), ring: c.boxShadow !== 'none',
    edge: [c.borderTopWidth, c.borderTopStyle, c.borderTopColor].join(' '), check: shown(b) ? 'before' : shown(a) ? 'after' : '', wide: Math.round(10 * r.width) / 10, words: Math.round(i.querySelector('.sp-oil').getBoundingClientRect().width - i.querySelector('.sp-ois').getBoundingClientRect().width) }; })`);
const groundsNow = () => js(`(() => { const g = (e) => { if (!e) return null; const c = getComputedStyle(e); return { ground: c.backgroundColor, image: c.backgroundImage, edge: [c.borderTopWidth, c.borderTopStyle, c.borderTopColor].join(' ') }; }, q = (s) => document.querySelector('.sp-menu ' + s);
  return { chosenPart: g(q('.sp-oi[data-option="fast"][aria-checked="true"]:not(.at)')), otherPart: g(q('.sp-oi[data-option="fast"][aria-checked="false"]:not(.at)')), row: g(q('.sp-oi[data-option="model"]:not(.at):not([aria-checked="true"])')), keys: g(q('.sp-oi[data-option="model"].at')) }; })()`);
const slashKey = () => js("[...document.querySelectorAll('.sp-menu > .lfilter kbd')].filter((k) => k.getClientRects().length).map((k) => k.textContent)");
const modeCell = (v) => `.sp-menu .sp-oi[data-option="mode"][data-value="${v}"]`;
await prestartOf('fast-on');
await intoPanel();
await page.mouse(2, 2);
await page.key('m');
await until(menuOpen);
const held = await groundsNow();
const slashByM = await slashKey();
for (let i = 0; i < 3; i++) await page.key('ArrowRight');
await until(() => js("document.querySelector('.sp-menu .sp-modes')?.hidden === false"));
const slashInRow = await slashKey();
const onAuto = await cellsNow();
await page.key('ArrowLeft');
const onPlan = await cellsNow();
await page.key('ArrowRight');
await page.key('ArrowRight');
const onBypass = await cellsNow();
await page.shot('session-chips-mode-row-keyboard-on-bypass.png');
const cellOf = (cells, v) => cells.find((c) => c.value === v);
const asKeys = (c) => !!c && c.at && c.ground === held.keys.ground && c.image === held.keys.image && c.bar === '3px 16px at 3px 50%' && !c.ring;
check('the session\'s mode (Auto) is marked as the speed\'s switch marks its chosen part: the check before its shape, the switch\'s fill and its 1 px edge, and no ring; every other part has the switch\'s edge and no ground, as a list\'s row at rest, and no check',
  !!held.chosenPart && cellOf(onPlan, 'auto').check === 'before' && !cellOf(onPlan, 'auto').ring && cellOf(onPlan, 'auto').ground === held.chosenPart.ground && cellOf(onPlan, 'auto').edge === held.chosenPart.edge
  && onPlan.filter((c) => !c.at && c.value !== 'auto').every((c) => c.check === '' && !c.ring && c.ground === held.row.ground && c.edge === held.otherPart.edge), { onPlan, held });
check('the keyboard\'s part has the ground and the bar of the keyboard\'s row in the lists, the bar 3 px by 16, 3 px inside the part\'s own edge: on the session\'s mode (Auto, which keeps its check), on Plan and on Bypass permissions',
  asKeys(cellOf(onAuto, 'auto')) && cellOf(onAuto, 'auto').check === 'before' && asKeys(cellOf(onPlan, 'plan')) && asKeys(cellOf(onBypass, 'bypassPermissions')) && [onAuto, onPlan, onBypass].every((cells) => cells.filter((c) => c.at).length === 1), { onAuto, onPlan, onBypass, keys: held.keys });
check('while the mode\'s row has the keyboard the search field shows no "/" key, which does nothing there; in the lists it shows it', JSON.stringify(slashByM) === '["/"]' && JSON.stringify(slashInRow) === '[]', { slashByM, slashInRow });
const [ex, ey] = await centre(modeCell('acceptEdits'));
await page.mouse(ex - 3, ey);
await page.mouse(ex, ey);
const underPointer = await cellsNow();
await page.mouse(2, 2);
check('a part under the pointer (Accept edits) is drawn as a list\'s row under the pointer is, the keyboard\'s ground and bar, and the part the keyboard left (Bypass permissions) is at rest again: no third look',
  asKeys(cellOf(underPointer, 'acceptEdits')) && !cellOf(underPointer, 'bypassPermissions').at && cellOf(underPointer, 'bypassPermissions').ground === held.row.ground, { underPointer, held });
// ← → ↑ ↓ move in the row exactly as h l k j do.
const walk = async (keys) => {
  const at = [];
  for (const k of keys) {
    await page.key(k);
    at.push(await js("document.querySelector('.sp-menu .sp-modes .sp-oi.at')?.dataset.value ?? ''"));
  }
  return at;
};
const byArrows = await walk(['ArrowLeft', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowUp']);
// Back to Accept edits, where the arrows began.
const byLetters = await walk(['h', 'h', 'h', 'h', 'k', 'j', 'l', 'l', 'l', 'l', 'j', 'k']);
check('the arrow keys move in the mode\'s row exactly as the letters do: ← and ↑ as h and k to the part before, → and ↓ as l and j to the next, and each stays at the row\'s ends',
  JSON.stringify(byArrows) === JSON.stringify(['default', 'default', 'default', 'acceptEdits', 'plan', 'auto', 'bypassPermissions', 'bypassPermissions', 'bypassPermissions', 'auto']) && JSON.stringify(byLetters.slice(2)) === JSON.stringify(byArrows), { byArrows, byLetters });
// Bypass permissions as the session's mode: five equal parts still, its
// triangle and the check, no words; its name is under the row.
state.session = asMode(FAST, 'bypassPermissions');
s.push('session');
await until(() => js(`document.querySelector('.sp-menu .sp-mode')?.getAttribute('aria-label') === 'Mode: Bypass permissions'`));
await page.key('ArrowRight');
const withBypass = await cellsNow();
const saysBypass = await js("document.querySelector('.sp-menu .sp-msay [data-on] b')?.textContent ?? ''");
await page.shot('session-chips-mode-row-bypass-chosen.png');
check('the row has five equal parts with no word in any, also while Bypass permissions is the session\'s mode: its part has the triangle and the check, and its name stands under the row with the keyboard on it',
  [onAuto, onPlan, onBypass, withBypass].every((cells) => cells.length === 5 && cells.every((c) => c.words === 0 && Math.abs(c.wide - cells[0].wide) <= 0.5)) && cellOf(withBypass, 'bypassPermissions').check === 'before' && cellOf(withBypass, 'bypassPermissions').at && saysBypass === 'Bypass permissions',
  { wide: [onAuto, withBypass].map((cells) => cells.map((c) => c.wide)), words: withBypass.map((c) => c.words), saysBypass, bypass: cellOf(withBypass, 'bypassPermissions') });
state.session = null;
s.push('session');
await until(() => js(`document.querySelector('.sp-menu .sp-mode')?.getAttribute('aria-label') === 'Mode: Auto'`));
await closeMenu();

// The mode's box: over the foot's button, their right edges in line. In
// a picker wide enough it is 288 px wide and stops short of the models'
// names; in a narrower one it takes the picker's inner width, 12 px in
// at both sides. No word of a list shows in part beside it, and its top
// edge crosses no word of a list.
// boxLies: the picker's width, the box's width and height, how far its
// edges are inside the foot's, its right edge against the button's,
// and the words of the lists it leaves in part (part: beside it; cut:
// across its top edge); atTop is how far its top edge is under the
// lists' top; gaps what stands between its top edge and its heading's
// words, its heading and its shapes, its shapes and the name under them;
// under what stands between the line under the name and its bottom
// edge; onLine how far its bottom edge is under the foot's top; row and
// head how tall a row of the lists and their heading are; clip what cuts
// its shadow.
const boxLies = () => js(`(() => { const m = document.querySelector('.sp-menu'), l = m.querySelector('.sp-modes'), b = m.querySelector('.sp-mode'), n = (x) => Math.round(10 * x) / 10, mr = m.getBoundingClientRect(), lr = l.getBoundingClientRect(), br = b.getBoundingClientRect(), fr = b.parentElement.getBoundingClientRect();
  const words = (e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); };
  const on = l.querySelector('.sp-msay [data-on]') || l.querySelector('.sp-msay'), cell = l.querySelector('.sp-oi').getBoundingClientRect();
  const texts = [...m.querySelectorAll('.sp-mc')].slice(0, 2).flatMap((c) => [...c.querySelectorAll('.sp-ml, .sp-oi:not([hidden]) > .sp-oil, .sp-otag:not([hidden]), .sp-nofind:not([hidden])')]).filter((e) => e.getClientRects().length).map((e) => [e.textContent.trim(), words(e)]).filter(([, t]) => t.width > 0);
  return { picker: n(mr.width), wide: n(lr.width), tall: n(lr.height), left: n(lr.left - fr.left), right: n(fr.right - lr.right), toButton: n(br.right - lr.right), over: n(br.top - lr.bottom), inside: lr.left >= mr.left && lr.top >= mr.top && lr.right <= mr.right && lr.bottom <= mr.bottom,
    atTop: n(lr.top - m.querySelector('.sp-mc').getBoundingClientRect().top), gaps: [n(words(l.querySelector('.sp-ml')).top - lr.top), n(cell.top - l.querySelector('.sp-ml').getBoundingClientRect().bottom), n(words(on).top - cell.bottom)], under: n(lr.bottom - words(on).bottom), onLine: n(lr.bottom - fr.top),
    row: n(m.querySelector('.sp-mc > .sp-oi:not([hidden])').getBoundingClientRect().height), head: n(m.querySelector('.sp-mc > .sp-ml').getBoundingClientRect().height), clip: getComputedStyle(l).clipPath, scrolls: l.scrollHeight > l.clientHeight + 1,
    part: texts.filter(([, t]) => t.left < lr.left - 0.5 && t.right > lr.left + 0.5 && t.bottom > lr.top + 0.5 && t.top < lr.bottom - 0.5).map(([w]) => w),
    cut: texts.filter(([, t]) => t.top < lr.top - 1 && t.bottom > lr.top + 1 && t.right > lr.left + 0.5 && t.left < lr.right - 0.5).map(([w]) => w) }; })()`);
const boxes = {};
for (const [w, h] of [[1440, 900], [1100, 900], [760, 900], [960, 520], [960, 420], [760, 420]]) {
  await page.size(w, h);
  await prestartOf('fast-on');
  await intoPanel();
  await page.key('p');
  await until(() => js("document.querySelector('.sp-menu .sp-modes')?.hidden === false"));
  boxes[`${w}x${h}`] = await boxLies();
  await closeMenu();
}
await page.size(1440, 900);
check('the mode\'s box leaves no word of a list in part beside it, and its top edge crosses no word of a list, at 1440, 1100 and 760 wide and in the short windows 960x520, 960x420 and 760x420; it is inside the picker, its right edge in line with the button\'s',
  Object.values(boxes).every((b) => !b.part.length && !b.cut.length && b.inside && b.toButton === 0), boxes);
check('in a picker wide enough (484 px at 1440, 524 at 760, where the panel is under the thread) the box is 288 px wide over the button, 12 px inside the foot\'s right edge; in a narrower one (334 px at 1100) it takes the picker\'s inner width, 12 px in at both sides',
  ['1440x900', '760x900'].every((k) => boxes[k].wide === 288 && boxes[k].right === 12) && boxes['1100x900'].left === 12 && boxes['1100x900'].right === 12, Object.fromEntries(Object.entries(boxes).map(([k, b]) => [k, [b.picker, b.wide, b.left, b.right]])));
// Its heading, its shapes, the name and the line stand together from its
// top edge at one set of distances at every size, with no hole between
// them. It is as tall as what is in it where that ends at a row's top
// (1440, 1100, 760); where it must go further up to a clean edge (the
// closer rows of a short window, a list that scrolled) the room it gains
// is under the words, less than a row of the lists. Its bottom edge lies on the foot's top
// line, and its shadow is cut there, so the foot's button is not dimmed.
const usual = boxes['1440x900'];
const gained = (b) => b.under - usual.under;
check('at every size the mode\'s box has its heading, its shapes, the name and the line together from its top edge, at the distances they have at 1440x900, with no hole between them: what room it gains to end at the top of a row of the lists is under the words, and less than a row is tall',
  Object.values(boxes).every((b) => b.gaps.every((g, i) => Math.abs(g - usual.gaps[i]) <= 0.5) && !b.scrolls && gained(b) >= -0.5 && gained(b) < b.row), Object.fromEntries(Object.entries(boxes).map(([k, b]) => [k, { gaps: b.gaps, under: b.under, tall: b.tall, atTop: b.atTop, row: b.row }])));
check('at 1440, 1100 and 760 the box is as tall as what is in it, about 100 px, with nothing empty under the words: under the line there is the box\'s own padding and no more',
  ['1440x900', '1100x900', '760x900'].every((k) => boxes[k].under <= 12 && boxes[k].tall <= 102), Object.fromEntries(Object.entries(boxes).map(([k, b]) => [k, { under: b.under, tall: b.tall }])));
check('the box\'s bottom edge lies on the foot\'s top line, not a pixel over it, and its shadow is cut at that edge: none of it falls on the foot and its button',
  Object.values(boxes).every((b) => b.onLine === 1 && /^inset\(-?\d+px -?\d+px 0px/.test(b.clip)), Object.fromEntries(Object.entries(boxes).map(([k, b]) => [k, [b.onLine, b.clip]])));

// One line under the name for every mode in the 288 px box, and no room
// kept for a second: the box is one height and the shapes stand at one
// place whatever mode the keyboard is on.
// saysNow is what stands under the row and how the box lies around it
// (left, right: how far its edges are inside the foot's);
// walkModes reads it with the keyboard on each shape, first to last.
const saysNow = () => js(`(() => { const m = document.querySelector('.sp-menu'), l = m.querySelector('.sp-modes'), s = l.querySelector('.sp-msay'), on = s.querySelector('[data-on]') || s, n = (x) => Math.round(10 * x) / 10, mr = m.querySelector('.sp-mode').parentElement.getBoundingClientRect(), lr = l.getBoundingClientRect();
  const rect = (node) => { const r = document.createRange(); r.selectNodeContents(node); return r.getBoundingClientRect(); };
  const name = on.querySelector('b'), line = [...on.childNodes].find((c) => c.nodeType === 3 && c.textContent.trim()), cells = [...l.querySelectorAll('.sp-oi')].map((c) => c.getBoundingClientRect());
  const nr = name ? rect(name) : null, tr = line ? rect(line) : null, pad = parseFloat(getComputedStyle(l).paddingRight) + 1;
  return { at: l.querySelector('.sp-oi.at')?.dataset.value || '', chosen: l.querySelector('.sp-oi[aria-checked="true"]')?.dataset.value || '', name: name?.textContent || '', line: line?.textContent || '', lineTall: tr ? n(tr.height) : 0, tall: n(lr.height), shapes: n(cells[0].top),
    whole: !!nr && !!tr && nr.left >= lr.left + pad - 0.5 && Math.max(nr.right, tr.right) <= lr.right - pad + 0.5 && tr.bottom <= lr.bottom - 1, wide: cells.map((c) => n(c.width)), cellsIn: cells.every((c) => c.left >= lr.left + pad - 0.5 && c.right <= lr.right - pad + 0.5),
    left: n(lr.left - mr.left), right: n(mr.right - lr.right), scrolls: l.scrollHeight > l.clientHeight + 1 }; })()`);
const walkModes = async () => {
  for (let i = 0; i < 4; i++) await page.key('ArrowLeft');
  const seen = [await saysNow()];
  for (let i = 0; i < 4; i++) {
    await page.key('ArrowRight');
    seen.push(await saysNow());
  }
  return seen;
};
const modesShown = () => until(() => js("document.querySelector('.sp-menu .sp-modes')?.hidden === false"));
const one = (seen, k) => new Set(seen.map((x) => x[k])).size === 1;
await prestartOf('fast-on');
await intoPanel();
await page.key('p');
await modesShown();
const says1440 = await walkModes();
await closeMenu();
check('under the row every mode has its name and one line in the 288 px box, none taking a second ("Edits without asking. Asks before commands." for Accept edits): the box is one height and the shapes stand at one place whatever mode the keyboard is on',
  says1440.map((x) => x.at).join() === Object.keys(NAMES).join() && says1440.every((x, i) => x.name === Object.values(NAMES)[i] && x.whole && x.lineTall > 0 && x.lineTall <= 18.5) && one(says1440, 'tall') && one(says1440, 'shapes') && says1440[1].line === 'Edits without asking. Asks before commands.',
  says1440.map((x) => [x.at, x.name, x.line, x.lineTall, x.tall, x.shapes, x.whole]));

// A click on a model while the mode's box shows chooses the model, and
// the keyboard goes to the effort's list as after any choice of a model:
// the box, which lies over that list, goes, so the keyboard's row is not
// under it.
await prestartOf('fast-on');
await intoPanel();
await page.mouse(2, 2);
await page.key('p');
await modesShown();
const opusRow = '.sp-menu .sp-mc .sp-oi[data-option="model"]';
await until(() => js(`(() => { const r = document.querySelector(${JSON.stringify(opusRow)}).getBoundingClientRect(); return slk.clickWaits(r.left + 40, r.top + r.height / 2) === 0; })()`));
from = s.posts.length;
const [opusX, opusY] = await js(`(() => { const r = document.querySelector(${JSON.stringify(opusRow)}).getBoundingClientRect(); return [r.left + 40, r.top + r.height / 2]; })()`);
await page.mouse(opusX, opusY, true);
await sleep(250);
const afterModel = await js(`(() => { const m = document.querySelector('.sp-menu'), l = m.querySelector('.sp-modes'), at = m.querySelector('.sp-oi.at'), lr = l.getBoundingClientRect(), ar = at?.getBoundingClientRect();
  const box = !l.hidden && l.getClientRects().length > 0;
  return { open: !m.hidden && m.getClientRects().length > 0, box, at: at ? at.dataset.option : '', under: box && !!ar && ar.bottom > lr.top && ar.top < lr.bottom && ar.right > lr.left && ar.left < lr.right }; })()`);
const modelSent = posts(from).map((p) => `${p.option} ${p.value}`);
const lineAfterModel = await js("[...document.querySelectorAll('#hints > *')].map((h) => h.textContent.trim())");
await page.shot('session-chips-click-on-a-model-with-the-mode-row.png');
await closeMenu();
state.outcomes.push([posts(from)[0]?.id, 'refused', 'Not in this check (an invented refusal).']);
s.push('outcomes');
await sleep(200);
check('p, then a click on a model beside the mode\'s box: the model is chosen, the picker stays with the keyboard in the effort\'s list, and the mode\'s box goes, so the keyboard\'s row is not under it',
  afterModel.open && !afterModel.box && afterModel.at === 'effort' && !afterModel.under && modelSent.length === 1 && modelSent[0].startsWith('model '), { afterModel, modelSent });
check('after that click the key line names the keys of the picker\'s lists, where the keyboard is, and no longer the row\'s',
  lineAfterModel.some((h) => /Model, effort/.test(h)) && lineAfterModel.some((h) => /Search/.test(h)), lineAfterModel);

// config.toml names Bypass permissions, which he has not chosen: the
// box marks no shape, and its heading says so.
await prestartOf('bypass-default');
await intoPanel();
await page.key('p');
await modesShown();
const headNow = () => js("[document.querySelector('.sp-menu .sp-modes > .sp-ml').textContent, document.querySelectorAll('.sp-menu .sp-modes .sp-oi[aria-checked=\"true\"]').length]");
const noneHead = await headNow();
await closeMenu();
await prestartOf('fast-on');
await intoPanel();
await page.key('p');
await modesShown();
const autoHead = await headNow();
await closeMenu();
check('before a session whose config.toml names Bypass permissions, which he has not chosen, the mode\'s box marks no shape and its heading says so, "Mode · none chosen yet"; with a mode marked the heading is "Mode"',
  JSON.stringify(noneHead) === JSON.stringify(['Mode · none chosen yet', 0]) && JSON.stringify(autoHead) === JSON.stringify(['Mode', 1]), { noneHead, autoHead });

// p in the narrowest window (480 px: the picker is 244 px wide, less
// than the box's 288): the box takes the picker's inner width, its five
// shapes equal inside it, and the words under them take the lines they
// need, in room as tall as the tallest of them, so the box is one height
// there too. The picker stands over the box's chips from the press on,
// 6 px above them.
// overChips is how far the picker's bottom edge is above the chips.
const overChips = () => js("(() => { const m = document.querySelector('.sp-menu').getBoundingClientRect(), c = document.querySelector('#session .sp-opts .sp-opt').getBoundingClientRect(); return Math.round(10 * (c.top - m.bottom)) / 10; })()");
await page.size(480, 900);
await prestartOf('fast-on');
await intoPanel();
await page.key('p');
await modesShown();
const over480 = await overChips();
const says480 = await walkModes();
await page.shot('session-chips-mode-row-480.png');
await closeMenu();
check('in a 480 px window (the picker is 244 px wide) p shows the mode\'s box at the picker\'s inner width, 12 px in at both sides, with five equal shapes inside it; every mode\'s name and line are whole inside the box, on the lines they need, and the box is one height and the shapes stand at one place whatever mode the keyboard is on',
  says480.map((x) => x.at).join() === Object.keys(NAMES).join() && says480.every((x) => x.left === 12 && x.right === 12 && x.whole && x.cellsIn && !x.scrolls && x.wide.every((w) => Math.abs(w - x.wide[0]) <= 0.5)) && one(says480, 'tall') && one(says480, 'shapes'),
  says480.map((x) => [x.at, x.left, x.right, x.lineTall, x.tall, x.shapes, x.whole, x.cellsIn, x.wide.join(' ')]));
// Bypass permissions chosen for the new session, in that window: its
// chip is in the box, the triangle alone beside the model's chip, with
// the warning line over it; and p marks the triangle's shape.
const bypassChip = () => js(`(() => { const q = (s) => document.querySelector('#session ' + s), r = (e) => (e?.getClientRects().length ? e.getBoundingClientRect() : null), n = (x) => Math.round(10 * x) / 10;
  const chip = q('.sp-opts .sp-opt[data-option="mode"]'), tri = r(chip?.querySelector('svg')), model = r(q('.sp-opts .sp-opt[data-option="model"]')), row = r(q('.sp-ctls')), warn = q('.sp-says .sp-warn'), c = r(chip);
  return { chip: c ? [n(c.left), n(c.right)] : null, triangle: !!tri && tri.width >= 10 && !!c && tri.left >= c.left && tri.right <= c.right, amber: chip ? getComputedStyle(chip.querySelector('svg')).color : '', inRow: !!c && !!row && c.left >= row.left - 0.5 && c.right <= row.right + 0.5, clear: !!c && !!model && c.right <= model.left + 0.5,
    says: chip?.innerText.trim() ?? null, label: chip?.getAttribute('aria-label') ?? null, warn: r(warn) ? warn.innerText.trim() : null }; })()`);
await prestartOf('bypass-picked');
await intoPanel();
const bypass480 = await bypassChip();
await page.shot('session-chips-bypass-chip-480.png');
await page.key('p');
await modesShown();
const overBypass480 = await overChips();
const bypassRow480 = await saysNow();
await page.shot('session-chips-bypass-mode-row-480.png');
await closeMenu();
await page.size(1440, 900);
check('with Bypass permissions chosen for the new session in a 480 px window its chip is in the box, whole: the triangle beside the model\'s chip, the name in its label, and the line "Claude Code acts without asking." over the chips; p shows the box with the triangle\'s shape marked and its name under the row',
  !!bypass480.chip && bypass480.triangle && bypass480.inRow && bypass480.clear && bypass480.label === 'Mode: Bypass permissions' && bypass480.warn === 'Claude Code acts without asking.' && bypassRow480.chosen === 'bypassPermissions' && bypassRow480.at === 'bypassPermissions' && bypassRow480.name === 'Bypass permissions' && bypassRow480.whole,
  { bypass480, bypassRow480 });
check('in a 480 px window the picker stands over the box\'s chips from the press on, 6 px above them, with the mode at its default and with Bypass permissions chosen: it does not lie on the chips until the next thing redraws it',
  over480 >= 5 && overBypass480 >= 5, { over480, overBypass480 });

// A running session whose change of mode Claude Code has not confirmed:
// the mode's chip says so, whole, before the model's; the box's heading
// is its noun alone, as beside any running session.
await show('mode-waiting');
await intoPanel();
const waiting = await js(`(() => { const q = (s) => document.querySelector('#session .sp-opts ' + s), chip = q('.sp-opt[data-option="mode"]'), b = chip?.querySelector('b'), model = q('.sp-opt[data-option="model"]');
  return { says: chip?.getClientRects().length ? b.textContent : null, whole: !!b && b.scrollWidth <= b.clientWidth, label: chip?.getAttribute('aria-label') ?? null, before: !!chip && !!model && chip.getBoundingClientRect().right <= model.getBoundingClientRect().left }; })()`);
await page.key('p');
await modesShown();
const waitingHead = await headNow();
await page.shot('session-chips-mode-not-confirmed.png');
await closeMenu();
check('beside a running session whose change of mode Claude Code has not confirmed the mode\'s chip says "not confirmed", whole, before the model\'s chip; the box\'s heading is "Mode" alone, with the mode the session still runs in marked',
  waiting.says === 'not confirmed' && waiting.whole && waiting.label === 'Mode: not confirmed' && waiting.before && JSON.stringify(waitingHead) === JSON.stringify(['Mode', 1]), { waiting, waitingHead });

// At 760 the key line names the options' keys before a session and
// beside a stopped one: they stand before the hints that give way first.
const hintsNow = () => js("[...document.querySelectorAll('#hints > *')].map((h) => [[...h.querySelectorAll('kbd')].map((k) => k.textContent).join(' '), [...h.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join('')].join(' '))");
await page.size(760, 900);
await prestartOf('fast-on');
await intoPanel();
const lineBefore = await hintsNow();
await show('bypass-stored');
await intoPanel();
const lineStopped = await hintsNow();
await page.size(1440, 900);
check('at 760 the key line names m and p before a session ("m p W b Model, mode, where, Chrome", ahead of Tab\'s hint) and beside a stopped one ("m p Model, mode", ahead of "Esc Back to the thread", which gives way first)',
  lineBefore.includes('m p W b Model, mode, where, Chrome') && JSON.stringify(lineStopped.slice(0, 3)) === JSON.stringify(['i Write', 'c Continue', 'm p Model, mode']) && !lineStopped.includes('Esc Back to the thread'), { lineBefore, lineStopped });

// ---------- What Enter does while a turn runs ----------
// keyLine is the key line's hints; note the left of the box's foot row.
const keyLine = () => js("[...document.querySelectorAll('#hints > *')].map((h) => h.textContent.trim())");
const notes = () => js("[...document.querySelectorAll('#session .sp-boxfoot .sp-does')].filter((d) => d.getClientRects().length).map((d) => d.textContent.trim())");
await show('working');
await intoPanel();
await page.key('i');
const emptyLine = await keyLine();
await page.type('Check the logs first');
const queueLine = await keyLine();
const queueTitle = await js("document.querySelector('#session .sp-send').title");
check('a turn runs and the cursor is in the box: the key line says "↵ Queue", the word of the button\'s title, with words typed and before any is',
  queueLine.includes('↵ Queue') && !queueLine.some((h) => /Send/.test(h)) && queueTitle.startsWith('Queue') && emptyLine.includes('↵ Queue'), { emptyLine, queueLine, queueTitle });
await setBox('');
await page.key('Escape');
await show('following');
await intoPanel();
await page.key('i');
await page.type('Check the logs first');
const sendLine = await keyLine();
check('no turn runs: the key line says "↵ Send"', sendLine.includes('↵ Send') && !sendLine.some((h) => /Queue/.test(h)), sendLine);
await setBox('');
await page.key('Escape');

// An interrupt on its way with words typed: the box's hint is not there
// to say it, so the left of the foot row does.
await show('working');
await intoPanel();
await until(() => js("(() => { const b = document.querySelector('#session .sp-send'); return !!b && slk.keyStill(b, performance.now()); })()"));
from = s.posts.length;
await page.key('x');
await sleep(150);
const pendEmpty = await notes();
await page.key('i');
await page.type('Check the logs first');
const pendTyped = await notes();
state.name = 'following';
s.push('pinned', 'thread-state', 'session');
await until(() => js("document.querySelector('#session .sp-send').title.startsWith('Send')"));
const pendOver = await notes();
const overLine = await keyLine();
check('an interrupt on its way and words typed: the left of the foot row says "Interrupting…"; with the box empty the box says it and the row says nothing; the turn over, the row says nothing and the key line "↵ Send" again',
  posts(from).length === 1 && JSON.stringify(pendEmpty) === '[]' && JSON.stringify(pendTyped) === JSON.stringify(['Interrupting…']) && JSON.stringify(pendOver) === '[]' && overLine.includes('↵ Send'), { pendEmpty, pendTyped, pendOver, overLine, sent: posts(from) });
await setBox('');
await page.key('Escape');

// ---------- A click on a list's arrow ----------
// A click on an arrow shows the next row it hides and chooses nothing:
// the row under an arrow (Max, in the effort's list of the model's
// picker in a short window) is never chosen by a pointer.
// listNow is a list that scrolls: the middle of each arrow's band, how
// far it scrolled, its arrows, and its last row (whole or not, and a
// point 6 px over its foot).
const listNow = (sel) => js(`(() => { const l = document.querySelector(${JSON.stringify(sel)}); if (!l || !l.getClientRects().length) return null;
  const r = l.getBoundingClientRect(), h = l.querySelector(':scope > .sp-ml')?.getBoundingClientRect().bottom ?? r.top, last = [...l.querySelectorAll(':scope > .sp-oi')].at(-1).getBoundingClientRect();
  return { below: [r.left + r.width / 2, r.bottom - l.clientTop - 8], above: [r.left + r.width / 2, h + 8], scrolled: Math.round(l.scrollTop), down: getComputedStyle(l, '::after').content !== 'none', up: getComputedStyle(l, '::before').content !== 'none',
    lastWhole: last.bottom <= r.bottom + 0.5, last: [last.left + last.width / 2, last.bottom - 6] }; })()`);
// onArrow clicks the arrow at an edge of the list, once the point has
// rested, and says what the list was, what it is, and what went to slk.
await js("(window.clickAts = [], addEventListener('click', (e) => window.clickAts.push(e.timeStamp), true), true)");
const onArrow = async (sel, edge) => {
  const was = await listNow(sel);
  from = s.posts.length;
  await js('(window.clickAts.length = 0, true)');
  if (was) await page.mouse(...was[edge], true);
  await sleep(150);
  const now = await listNow(sel);
  return { edge, stood: !!was && (edge === 'below' ? was.down : was.up), moved: !!was && !!now && (edge === 'below' ? now.scrolled > was.scrolled : now.scrolled < was.scrolled), open: await menuOpen(), sent: posts(from).map((p) => `${p.option} ${p.value}`), at: (await js('window.clickAts'))[0] ?? null, was, now };
};
const tookNothing = (a) => a.stood && a.moved && a.open && !a.sent.length;
// The model's picker at 960x420: the effort's list hides its last row,
// Max, under its foot. A click on its arrow down brings Max up, whole,
// under the pointer.
const EFFORTS = '.sp-menu .sp-mc:nth-of-type(2)';
await page.size(960, 420);
await prestartOf('fast-on');
await page.key('m');
await until(menuOpen);
await untilItemStill();
const effortDown = await onArrow(EFFORTS, 'below');
// A second click at once is a click on a row that just moved.
from = s.posts.length;
page.refusedPress('a click 100 ms after the arrow brought a row under the pointer', { at: effortDown.at == null ? null : effortDown.at + 100 });
if (effortDown.was) await page.mouse(...effortDown.was.below, true);
await sleep(200);
const twice = { open: await menuOpen(), sent: posts(from).map((p) => `${p.option} ${p.value}`) };
// Rested, the row takes the click.
from = s.posts.length;
await sleep(500); // past the double click's time (page.js, multiClick), or it is one with the click before
if (effortDown.now) await page.mouse(...effortDown.now.last, true);
await sleep(200);
const rested = posts(from).map((p) => `${p.option} ${p.value}`);
state.outcomes.push([posts(from)[0]?.id, 'refused', 'Not in this check (an invented refusal).']);
s.push('outcomes');
await until(async () => !(await chipSays(MODEL)).onItsWay);
await closeMenu();
// At 960x350 the models' list hides rows too. The picker opens with the
// session's model, the last of its list, in view under an arrow up; with
// the keyboard on Max the effort's list has one as well.
await page.size(960, 350);
await prestartOf('fast-on');
await page.key('m');
await until(menuOpen);
await untilItemStill();
const openedShort = await shortPicker();
await page.key('ArrowRight');
await page.key('j');
await page.key('j');
await untilItemStill();
const effortUp = await onArrow(EFFORTS, 'above');
const modelUp = await onArrow('.sp-menu .sp-mc:nth-of-type(1)', 'above');
check('a click on a list\'s arrow chooses nothing, leaves the picker open and shows the next row the arrow hid: in the model\'s picker at 960x420 the arrow down of the effort\'s list, which stands over Max, its last row; at 960x350 the arrow up of the effort\'s list and the arrow up of the models\'',
  [effortDown, effortUp, modelUp].every(tookNothing) && effortDown.now.lastWhole && !effortDown.now.down, { effortDown, effortUp, modelUp });
check('the model\'s picker opened at 960x350 has the keyboard\'s row, the session\'s model and the last of its list, whole in view under an arrow up',
  openedShort.at === 'model default whole' && openedShort.model.scrolled > 0 && openedShort.model.above === '▴', openedShort);
check('a second click 100 ms after the arrow\'s, on the row it brought under the pointer (Max), chooses nothing; the row, whole and rested, takes a click',
  effortDown.at != null && twice.open && !twice.sent.length && JSON.stringify(rested) === '["effort max"]', { twice, rested });
await closeMenu();
await page.size(1440, 900);

// ---------- Two choices on their way, and what a refusal says ----------
// Each chip has its own choice on its way: a refusal of the first puts
// back that chip and leaves the other. The refusal ends with what the
// option still is.

await show('following');
await intoPanel();
await page.key('p');
await untilItemStill();
await page.key('k');
await untilItemStill();
from = s.posts.length;
await page.key('Enter');
await afterMenu();
await page.key('m');
await untilItemStill();
await page.key('j');
await untilItemStill();
await page.key('Enter');
await closeMenu();
await sleep(200);
const two = posts(from);
const both = [await chipSays(MODE), await chipSays(MODEL)];
state.outcomes.push([two[0]?.id, 'refused', 'Not now (an invented refusal).']);
s.push('outcomes');
await until(async () => !(await chipSays(MODE)).onItsWay);
const oneBack = [await chipSays(MODE), await chipSays(MODEL)];
const modeToast = await toasts();
state.outcomes.push([two[1]?.id, 'refused', 'Not that one (an invented refusal).']);
s.push('outcomes');
await until(async () => !(await chipSays(MODEL)).onItsWay);
const bothBack = [await chipSays(MODE), await chipSays(MODEL)];
const modelToast = await toasts();
check('a mode chosen, then a model, before slk answers; slk refuses the mode: the mode\'s chip says slk\'s mode again, not dim, and the model\'s chip still shows its choice on its way; slk refuses the model: its chip says slk\'s model again',
  two.map((p) => `${p.option} ${p.value}`).join() === 'mode plan,model sonnet' && both.map((c) => `${c.name} ${c.onItsWay}`).join() === 'Plan true,Sonnet 5.5 true' && oneBack.map((c) => `${c.name} ${c.onItsWay}`).join() === 'Auto false,Sonnet 5.5 true'
    && bothBack.map((c) => `${c.name} ${c.onItsWay}`).join() === 'Auto false,Opus 5.6 false', { two: two.map((p) => `${p.option} ${p.value}`), both, oneBack, bothBack });
check('a refusal ends with what the option still is, after slk\'s reason: "Mode is still Auto." and "Model is still Opus 5.6."',
  modeToast.includes('Not now (an invented refusal). Mode is still Auto.') && modelToast.includes('Not that one (an invented refusal). Model is still Opus 5.6.'), { modeToast, modelToast });

// The other order: the model's choice settles first, and the mode's
// chip, the piece before it in the row, keeps its own.
await show('following');
await intoPanel();
await page.key('p');
await untilItemStill();
await page.key('k');
await untilItemStill();
from = s.posts.length;
await page.key('Enter');
await afterMenu();
await page.key('m');
await untilItemStill();
await page.key('j');
await untilItemStill();
await page.key('Enter');
await closeMenu();
await sleep(200);
const pair = posts(from);
state.outcomes.push([pair[1]?.id, 'refused', 'Not that model (an invented refusal).']);
s.push('outcomes');
await until(async () => !(await chipSays(MODEL)).onItsWay);
await sleep(150);
const modelFirst = [await chipSays(MODE), await chipSays(MODEL)];
check('a mode chosen, then a model, and slk refuses the model first: the model\'s chip says slk\'s model again and the mode\'s chip still shows its choice on its way',
  pair.map((p) => `${p.option} ${p.value}`).join() === 'mode plan,model sonnet' && modelFirst.map((c) => `${c.name} ${c.onItsWay}`).join() === 'Plan true,Opus 5.6 false', { pair: pair.map((p) => `${p.option} ${p.value}`), modelFirst });
// A refusal that arrives with another thread's panel showing (the same
// thread's name in another workspace, which runs in Plan) says slk's
// reason and nothing of that thread's mode. The mode's choice above is
// still on its way.
// inTeam shows the open thread's name in workspace team, with its panel
// (the panel shows only while the thread part and the session part name
// one workspace).
const inTeam = async (team, session) => {
  state.team = team === 'T1' ? '' : team;
  state.session = session;
  s.push('head', 'thread', 'box', 'pinned', 'thread-state', 'session');
  const ok = await until(() => js(`document.querySelector('#thread > .msgs')?.dataset.team === ${JSON.stringify(team)} && !!document.querySelector('[data-of^="session ${team} "]')?.getClientRects().length`));
  await sleep(250);
  return ok;
};
const elsewhere = (await inTeam('T2', asPlan(FOLLOWING, 'Plan'))) && (await chipSays(MODE)).name === 'Plan';
state.outcomes.push([pair[0]?.id, 'refused', 'Not on that thread (an invented refusal).']);
s.push('outcomes');
await until(async () => (await toasts()).includes('Not on that thread'));
const fromAfar = (await toasts()).split(' | ').find((t) => t.includes('Not on that thread')) || '';
check('a refusal of a choice made on one thread that arrives with another thread\'s panel showing says slk\'s reason alone, not what that thread\'s mode is', elsewhere && fromAfar === 'Not on that thread (an invented refusal).', { elsewhere, fromAfar });
await inTeam('T1', null);

// ---------- A choice on its way shows in the picker too ----------
// The check moves to the row chosen with the press, dim as the chip is,
// and off the row slk still marks; a refusal puts it back, and slk's own
// drawing of the choice is not dim.
// checked is the rows of option that carry the check, each with whether
// it is on its way and whether its check is dim.
const checked = (option) => js(`[...document.querySelectorAll('.sp-menu .sp-oi[data-option="${option}"]')].filter((r) => r.getAttribute('aria-checked') === 'true').map((r) => r.querySelector('.sp-oil').textContent.trim() + (r.hasAttribute('aria-busy') ? ', on its way' : '') + (Number(getComputedStyle(r, '::after').opacity) < 1 ? ', dim' : ''))`);
// asSonnet is the part slk draws once the session runs on Sonnet 5.5.
const asSonnet = (html) => html.replace('aria-label="Model: Opus 5.6, High"', 'aria-label="Model: Sonnet 5.5, High"').replace('<b>Opus 5.6</b>', '<b>Sonnet 5.5</b>')
  .replace('data-option="model" data-value="sonnet" aria-checked="false"', 'data-option="model" data-value="sonnet" aria-checked="true"').replace('data-option="model" data-value="opus" aria-checked="true"', 'data-option="model" data-value="opus" aria-checked="false"');
const chooseSonnet = async () => {
  await show('following');
  await intoPanel();
  await page.key('m');
  await untilItemStill();
  await page.key('j');
  await untilItemStill();
  from = s.posts.length;
  // What the picker's rows say at the moment the chip first shows the
  // choice, before the page paints either.
  await js(`(() => { window.checkedWithChip = null; const chip = document.querySelector(${JSON.stringify(MODEL)});
    const o = new MutationObserver(() => { if (chip.getAttribute('aria-busy') !== 'true') return; o.disconnect();
      window.checkedWithChip = [...document.querySelectorAll('.sp-menu .sp-oi[data-option="model"][aria-checked="true"]')].map((r) => r.querySelector('.sp-oil').textContent.trim()); });
    o.observe(chip, { attributes: true, attributeFilter: ['aria-busy'] }); return true; })()`);
  await page.key('Enter');
};
// The key line's word from the rows before goes first: the pictures
// taken here show what these presses said and nothing older.
await js('(slk.untoast(), true)');
const checkedBefore = await (async () => { await show('following'); await intoPanel(); await page.key('m'); await untilItemStill(); const c = await checked('model'); await closeMenu(); return c; })();
await chooseSonnet();
const withChip = await js('window.checkedWithChip');
const modelPicked = { model: await checked('model'), effort: await checked('effort'), chip: await chipSays(MODEL), open: await menuOpen(), at: await js("document.querySelector('.sp-menu .sp-oi.at .sp-oil')?.textContent.trim()") };
await sleep(200);
sent = posts(from);
await page.shot('session-chips-pick-check-on-its-way.png');
check('a model chosen in the picker: with the press the check is on the row chosen, dim as its chip, and off the row slk still marks (the rows say so at the moment the chip first shows the choice); the picker stays open with the keyboard on the effort, whose check is as it was',
  JSON.stringify(checkedBefore) === '["Opus 5.6"]' && JSON.stringify(withChip) === '["Sonnet 5.5"]' && JSON.stringify(modelPicked.model) === '["Sonnet 5.5, on its way, dim"]' && JSON.stringify(modelPicked.effort) === '["High"]' && modelPicked.chip.name === 'Sonnet 5.5' && modelPicked.chip.onItsWay
    && modelPicked.open && modelPicked.at === 'High' && sent.length === 1 && sent[0].option === 'model' && sent[0].value === 'sonnet', { checkedBefore, withChip, modelPicked, sent: sent.map((p) => `${p.option} ${p.value}`) });
state.outcomes.push([sent[0]?.id, 'refused', 'Not that model now (an invented refusal).']);
s.push('outcomes');
await until(async () => !(await chipSays(MODEL)).onItsWay);
const refusedBack = { model: await checked('model'), chip: await chipSays(MODEL), open: await menuOpen() };
await page.shot('session-chips-pick-check-refused.png');
check('slk refuses that model: the check is back on the row slk marks, not dim, in the picker still open, and the chip says slk\'s model',
  JSON.stringify(refusedBack.model) === '["Opus 5.6"]' && refusedBack.chip.name === 'Opus 5.6' && !refusedBack.chip.onItsWay && refusedBack.open, refusedBack);
await closeMenu();
await afterMenu();
await chooseSonnet();
state.session = asSonnet(FOLLOWING);
s.push('session');
await until(async () => !(await chipSays(MODEL)).onItsWay);
const taken = { model: await checked('model'), chip: await chipSays(MODEL), open: await menuOpen() };
check('slk draws the session on the model chosen: the check on its row is slk\'s own, not dim',
  JSON.stringify(taken.model) === '["Sonnet 5.5"]' && taken.chip.name === 'Sonnet 5.5' && !taken.chip.onItsWay && taken.open, taken);
await closeMenu();
await afterMenu();
state.session = null;
// The rows act by the check they show. Enter on the row with the dim
// check sends nothing more; Enter on the row slk still marks, which
// shows no check now, sends that choice, and so takes the first back.
await chooseSonnet();
const firstFrom = from;
await page.key('h');
const onDim = await js("document.querySelector('.sp-menu .sp-oi.at .sp-oil')?.textContent.trim()");
await untilItemStill();
from = s.posts.length;
await page.key('Enter');
await sleep(150);
const sentAgain = posts(from).map((p) => `${p.option} ${p.value}`);
await page.key('h');
await page.key('k');
await untilItemStill();
await page.key('Enter');
await sleep(150);
const takenBack = { sent: posts(from).map((p) => `${p.option} ${p.value}`), model: await checked('model'), chip: await chipSays(MODEL) };
check('Enter again on the row with the dim check sends nothing more; Enter on the row slk still marks, Opus 5.6, sends it and the dim check and the chip go to it',
  onDim === 'Sonnet 5.5' && !sentAgain.length && JSON.stringify(takenBack.sent) === '["model opus"]' && JSON.stringify(takenBack.model) === '["Opus 5.6, on its way, dim"]' && takenBack.chip.name === 'Opus 5.6' && takenBack.chip.onItsWay, { onDim, sentAgain, takenBack });
// slk takes both, and its drawing ends as it began, on Opus 5.6: no new
// drawing of the chip comes to end what is on its way, so slk's word
// that the second is done ends it. Its word on the first alone ends
// nothing: the second is still on its way.
const [firstSent, secondSent] = posts(firstFrom);
state.outcomes.push([firstSent?.id, 'done', '']);
s.push('outcomes');
await sleep(300);
const firstDone = { model: await checked('model'), chip: await chipSays(MODEL) };
state.outcomes.push([secondSent?.id, 'done', '']);
s.push('outcomes');
const settledBack = await until(async () => !(await chipSays(MODEL)).onItsWay);
const bothDone = { model: await checked('model'), chip: await chipSays(MODEL) };
check('slk takes both, the model chosen and then Opus 5.6 again, and draws nothing new: after its word on the first the check and the chip are still dim on Opus 5.6; after its word on the second they are on Opus 5.6 and not dim',
  JSON.stringify(firstDone.model) === '["Opus 5.6, on its way, dim"]' && firstDone.chip.onItsWay && settledBack && JSON.stringify(bothDone.model) === '["Opus 5.6"]' && bothDone.chip.name === 'Opus 5.6' && !bothDone.chip.onItsWay,
  { sent: [firstSent, secondSent].map((p) => p && `${p.option} ${p.value}`), firstDone, settledBack, bothDone });
// slk draws the chip anew, which ends what was on its way, for the rows
// after this one.
state.session = asSonnet(FOLLOWING);
s.push('session');
await until(async () => !(await chipSays(MODEL)).onItsWay);
await closeMenu();
await afterMenu();
state.session = null;
// An effort closes the picker: the picker opened again while the choice
// is on its way shows it the same.
await show('following');
await intoPanel();
await page.key('m');
await untilItemStill();
await page.key('ArrowRight');
await page.key('j');
await untilItemStill();
from = s.posts.length;
await page.key('Enter');
await afterMenu();
await page.key('m');
await untilItemStill();
const effortPicked = { effort: await checked('effort'), model: await checked('model'), chip: await chipSays(MODEL) };
await page.shot('session-chips-pick-effort-on-its-way.png');
sent = posts(from);
state.outcomes.push([sent[0]?.id, 'refused', 'Not that effort (an invented refusal).']);
s.push('outcomes');
await until(async () => !(await chipSays(MODEL)).onItsWay);
const effortBack = await checked('effort');
await closeMenu();
await afterMenu();
check('an effort chosen closes the picker; opened again while the choice is on its way, the check is on the effort chosen, dim, and the model\'s is as it was; once slk refuses it the check is back on High',
  sent.length === 1 && sent[0].option === 'effort' && sent[0].value === 'xhigh' && JSON.stringify(effortPicked.effort) === '["Extra high, on its way, dim"]' && JSON.stringify(effortPicked.model) === '["Opus 5.6"]' && effortPicked.chip.onItsWay && JSON.stringify(effortBack) === '["High"]',
  { sent: sent.map((p) => `${p.option} ${p.value}`), effortPicked, effortBack });

// ---------- An interrupt the turn outlives ----------
// The wait for an interrupted turn to end has a bound, 10 s: after it x
// and the button take a press again.
const pendingNow = async () => ({ ...(await js("(() => { const b = document.querySelector('#session .sp-send'); return { busy: b.getAttribute('aria-busy') === 'true', title: b.title, box: document.getElementById('session-box').placeholder }; })()")), line: await keyLine() });
await show('working');
await intoPanel();
await until(() => js("(() => { const b = document.querySelector('#session .sp-send'); return !!b && slk.keyStill(b, performance.now()); })()"));
from = s.posts.length;
await page.key('x');
await sleep(150);
const waits = await pendingNow();
await sleep(8000);
const at8 = await pendingNow();
await until(async () => !(await pendingNow()).busy, 6000);
const freed = await pendingNow();
await sleep(450);
await page.key('x');
await sleep(200);
const again = await pendingNow();
check('an interrupt the turn outlives: 8 s after x it still shows on its way, and after 10 s the pending sign and "Interrupting…" are gone, the key line names x again, and x sends the interrupt again',
  waits.busy && waits.box === 'Interrupting…' && !waits.line.includes('x Interrupt') && at8.busy && !freed.busy && freed.title === 'Interrupt its turn (x)' && freed.box !== 'Interrupting…' && freed.line.includes('x Interrupt') && again.busy
    && posts(from).map((p) => p.type).join() === 'interrupt-session,interrupt-session', { waits, at8, freed, again, sent: posts(from).map((p) => p.type) });
// slk fails the first interrupt, late: the second is still on its way.
state.outcomes.push([posts(from)[0]?.id, 'failed', 'The first one failed, late (an invented failure).']);
s.push('outcomes');
await until(async () => (await toasts()).includes('The first one failed, late'));
await sleep(150);
const later = await pendingNow();
check('the first interrupt fails after the second went: the second still shows on its way, and x is not on the key line', again.busy && later.busy && later.box === 'Interrupting…' && !later.line.includes('x Interrupt'), { later, toasts: await toasts() });
state.name = 'following';
s.push('pinned', 'thread-state', 'session');
await until(() => js("document.querySelector('#session .sp-send').title.startsWith('Send')"));

// ---------- The model's picker is searched ----------
// A field across the picker's top, the channel list's filter field
// (listfilter.js), as All keys' is: / puts the cursor in it, a click
// too, and what is typed leaves the models whose name holds it. The
// picker opens with the cursor on it, and its keys move as before.
const searchNow = () => js(`(() => {
  const m = document.querySelector('.sp-menu'), box = m.querySelector(':scope > .lfilter'), f = box?.querySelector('input');
  if (m.hidden || !f || !f.getClientRects().length) return null;
  const b = box.getBoundingClientRect(), mr = m.getBoundingClientRect();
  const shown = (o) => [...m.querySelectorAll('.sp-oi[data-option="' + o + '"]')].filter((r) => r.getClientRects().length).map((r) => r.querySelector('.sp-oil').textContent.trim());
  const none = m.querySelector('.sp-nofind');
  return { placeholder: f.placeholder, value: f.value, cursor: document.activeElement === f, onMenu: document.activeElement === m,
    caps: [...box.querySelectorAll('kbd')].filter((k) => k.getClientRects().length).map((k) => k.textContent),
    atTop: b.bottom <= m.querySelector('.sp-mc').getBoundingClientRect().top + 1 && b.left - mr.left <= 8 && mr.right - b.right <= 8 && b.top - mr.top <= 8,
    models: shown('model'), efforts: shown('effort').length, at: m.querySelector('.sp-oi.at .sp-oil')?.textContent.trim() || '',
    none: none && none.getClientRects().length ? none.textContent : '', size: [Math.round(mr.width), Math.round(mr.height)],
    edges: [getComputedStyle(box).outlineStyle, getComputedStyle(m).outlineStyle] };
})()`);
const MODELS = ['Opus 5.6', 'Sonnet 5.5', 'Haiku 5.5', 'Fable 5.2'];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sentOptions = (from) => posts(from).filter((p) => p.type === 'set-session-option').map((p) => `${p.option} ${p.value}`);
// refusePick has slk refuse the choice sent since from, so the check and
// the chip are slk's own again for the rows that follow: a choice on its
// way keeps its check until slk draws the chip anew or refuses it, the
// stub draws nothing anew for a choice, and Enter on a row that has the
// check sends nothing.
const refusePick = async (from) => {
  state.outcomes.push([posts(from).find((p) => p.type === 'set-session-option')?.id, 'refused', 'Not in this check (an invented refusal).']);
  s.push('outcomes');
  await until(async () => !(await chipSays(MODEL)).onItsWay);
};
const openPicker = async (name = 'following') => {
  await show(name);
  await intoPanel();
  await sleep(450);
  await page.key('m');
  await until(menuOpen);
  await untilItemStill();
};
await page.size(1440, 900);
await openPicker();
const atOpen = await searchNow();
const lineAtOpen = await keyLine();
await page.shot('session-chips-search-at-rest.png');
await page.key('j');
const afterJ = await searchNow();
check('the model\'s picker has a search field across its top that says "Search models", with / in its cap; the picker opens with the cursor on it and the keyboard on the session\'s model, j moves the keyboard as before, and the key line names / Search before Esc Close',
  !!atOpen && atOpen.placeholder === 'Search models' && same(atOpen.caps, ['/']) && atOpen.atTop && !atOpen.cursor && atOpen.onMenu && atOpen.at === 'Opus 5.6' && same(atOpen.models, MODELS)
    && afterJ?.at === 'Sonnet 5.5' && afterJ.onMenu && lineAtOpen.indexOf('/ Search') >= 0 && lineAtOpen.indexOf('/ Search') === lineAtOpen.indexOf('Esc Close') - 1, { atOpen, afterJ, lineAtOpen });

await page.key('/');
const inField = await searchNow();
const lineInField = await keyLine();
await page.shot('session-chips-search-in-field.png');
check('/ puts the cursor in the field: its cap says Esc, the field has the keyboard\'s edge and the picker none, the keyboard stays on its model, and the key line names ↑↓ Move, ↵ Choose and Esc Back',
  !!inField && inField.cursor && same(inField.caps, ['Esc']) && inField.edges[0] === 'solid' && inField.edges[1] === 'none' && inField.at === 'Sonnet 5.5' && same(lineInField, ['↑↓ Move', '↵ Choose', 'Esc Back']), { inField, lineInField });

await page.type('HAIKU');
const narrowed = await searchNow();
const lineNarrowed = await keyLine();
await page.shot('session-chips-search-one-found.png');
check('"HAIKU" typed there is the field\'s text, case aside (h, k and u type; none is the picker\'s key): Haiku 5.5 is the one model left, with the keyboard on it; the efforts and the picker\'s size are as they were, and Esc now says Clear',
  !!narrowed && narrowed.value === 'HAIKU' && narrowed.cursor && same(narrowed.models, ['Haiku 5.5']) && narrowed.at === 'Haiku 5.5' && narrowed.efforts === atOpen?.efforts && same(narrowed.size, atOpen?.size) && !narrowed.none
    && same(lineNarrowed, ['↑↓ Move', '↵ Choose', 'Esc Clear']), { narrowed, lineNarrowed });

await page.key('Escape');
const cleared = await searchNow();
const lineCleared = await keyLine();
await page.key('Escape');
await afterMenu();
check('Esc clears the search and leaves the field: every model is back, the cursor is on the picker, which stays open with the keyboard on its row; Esc again closes the picker',
  !!cleared && cleared.value === '' && !cleared.cursor && cleared.onMenu && same(cleared.models, MODELS) && cleared.at === 'Haiku 5.5' && lineCleared.includes('/ Search') && lineCleared.includes('Esc Close') && !(await menuOpen()), { cleared, lineCleared });
check('the picker closed after a search leaves the keys in the Claude Code panel, as one closed with no search does: the field is the panel\'s own, not another field the cursor left the panel for',
  await js('slk.session.active()'), { active: await js('slk.session.active()'), place: await js('slk.columns.at()') });

// A letter with the picker open and the cursor not in the field, as when
// he cleared the search and types the next name without /: it does
// nothing. It starts no search, and it does not close the picker, which
// would give the rest of the word to the panel (its s hides the panel).
await openPicker();
await page.key('/');
await page.type('son');
await page.key('Escape');
from = s.posts.length;
for (const k of 'opus') {
  await sleep(120);
  await page.key(k);
}
await sleep(100);
const lettered = { now: await searchNow(), panel: await js("!!document.getElementById('session').getClientRects().length"), posts: posts(from).length };
await page.key('j');
const letteredJ = await searchNow();
await page.key('Escape');
await afterMenu();
const letteredEnd = { open: await menuOpen(), active: await js('slk.session.active()') };
// A page that gave the letters to the panel hid it: the rows after this
// one start from the panel shown, whatever this one found.
if (!(await panelShows())) {
  await toThread();
  await page.key('s');
  await until(panelShows);
}
check('"opus" typed with the picker open and the cursor on it, right after Esc cleared a search, does nothing: the picker stays open with every model, the field empty and the keyboard on its row, the panel still shows and nothing is sent; j then moves the keyboard, and Esc closes the picker with the keys in the panel',
  !!lettered.now && lettered.now.value === '' && !lettered.now.cursor && lettered.now.onMenu && same(lettered.now.models, MODELS) && lettered.now.at === 'Sonnet 5.5' && lettered.panel && !lettered.posts
    && letteredJ?.at === 'Haiku 5.5' && !letteredEnd.open && letteredEnd.active, { lettered, letteredJ, letteredEnd });

await openPicker();
await page.key('/');
from = s.posts.length;
await page.type('zz');
const nothing = await searchNow();
const lineNothing = await keyLine();
await page.shot('session-chips-search-none-found.png');
await page.key('ArrowDown');
await page.key('Enter');
await sleep(150);
const stillNothing = await searchNow();
check('a search no model\'s name holds says "No models found." where the models were, the key line names Esc Clear alone, and ↓ and Enter there do nothing: nothing is sent and the picker stays open with the cursor in the field',
  !!nothing && same(nothing.models, []) && nothing.none === 'No models found.' && nothing.at === '' && same(lineNothing, ['Esc Clear']) && !!stillNothing && stillNothing.cursor && stillNothing.at === '' && !sentOptions(from).length, { nothing, lineNothing, stillNothing, sent: sentOptions(from) });

await page.key('Backspace');
const oneDeleted = await searchNow();
await page.key('Backspace');
const allDeleted = await searchNow();
check('letters deleted after "No models found.": "z" still finds none and no row has the keyboard; the field emptied brings every model back with the keyboard on the session\'s model, Opus 5.6, as the picker opens, the cursor still in the field',
  !!oneDeleted && oneDeleted.value === 'z' && oneDeleted.none === 'No models found.' && oneDeleted.at === '' && !!allDeleted && allDeleted.value === '' && allDeleted.cursor && same(allDeleted.models, MODELS) && allDeleted.at === 'Opus 5.6' && !allDeleted.none, { oneDeleted, allDeleted });
await page.type('o 5');
const twoLeft = await searchNow();
await page.shot('session-chips-search-two-found.png');
await page.key('ArrowDown');
const second2 = await searchNow();
await page.key('ArrowDown');
const round = await searchNow();
check('each word of the search is looked for: "o 5" leaves Opus 5.6 and Sonnet 5.5, in their order, with the keyboard on the first, since no name starts with what was typed; ↓ in the field goes to the second and then round to the first, the cursor still in the field',
  !!twoLeft && same(twoLeft.models, ['Opus 5.6', 'Sonnet 5.5']) && twoLeft.at === 'Opus 5.6' && second2?.at === 'Sonnet 5.5' && round?.at === 'Opus 5.6' && round.cursor, { twoLeft, second2, round });
for (let i = 0; i < 'o 5'.length; i++) await page.key('Backspace');
await page.type('s');
const startsS = await searchNow();
await page.key('Backspace');
await page.type('5.5');
const noStart = await searchNow();
check('"s" leaves Opus 5.6 and Sonnet 5.5 with the keyboard on Sonnet 5.5, whose name starts with it, under Opus 5.6; "5.5", which no name starts with, leaves Sonnet 5.5 and Haiku 5.5 with the keyboard on the first',
  !!startsS && same(startsS.models, ['Opus 5.6', 'Sonnet 5.5']) && startsS.at === 'Sonnet 5.5' && !!noStart && same(noStart.models, ['Sonnet 5.5', 'Haiku 5.5']) && noStart.at === 'Sonnet 5.5', { startsS, noStart });

// Enter acts at once on a model his own typing left: the row is where
// his letters put it, as what Jump's or All keys' search finds is.
for (let i = 0; i < '5.5'.length; i++) await page.key('Backspace');
const refusals = async () => (await toasts()).split('The menu just opened or changed').length - 1;
const refusedBefore = await refusals();
const broughtAt = page.whenTrue(`document.querySelectorAll('.sp-menu .sp-oi[data-option="model"]:not([hidden])').length === 1`);
from = s.posts.length;
await page.type('son');
const movedAt = await broughtAt;
await page.key('Enter', { at: movedAt + 50 });
await sleep(200);
const chosen = await searchNow();
const chosenSent = sentOptions(from);
check('"son" typed, then Enter 50 ms after it brought Sonnet 5.5 under the keyboard, chooses it at once: the model is sent once and nothing is refused, the search is over with every model back and the cursor on the picker, and the keyboard is on the effort',
  movedAt != null && same(chosenSent, ['model sonnet']) && (await refusals()) === refusedBefore && !!chosen && chosen.value === '' && !chosen.cursor && chosen.onMenu && same(chosen.models, MODELS) && chosen.at === 'High',
  { movedAt, chosen, sent: chosenSent, says: await toasts() });
// Esc until the picker is closed: the first clears a search still there.
for (let i = 0; i < 3 && (await menuOpen()); i++) await page.key('Escape');
await refusePick(from);
await afterMenu();
// The same Enter on the row the keyboard landed on by the name's start:
// "s", Enter is Sonnet 5.5, not Opus 5.6 above it.
await openPicker();
await page.key('/');
const sLeft = page.whenTrue(`document.querySelectorAll('.sp-menu .sp-oi[data-option="model"]:not([hidden])').length === 2`);
from = s.posts.length;
await page.type('s');
const sLeftAt = await sLeft;
const sAt = (await searchNow())?.at;
await page.key('Enter', { at: sLeftAt + 50 });
await sleep(200);
const sSent = sentOptions(from);
check('"s" typed puts the keyboard on Sonnet 5.5, and Enter 50 ms after chooses it at once: model sonnet is sent, not Opus 5.6 above it, and nothing is refused',
  sLeftAt != null && sAt === 'Sonnet 5.5' && same(sSent, ['model sonnet']) && (await refusals()) === refusedBefore, { sLeftAt, sAt, sent: sSent, says: await toasts() });
for (let i = 0; i < 3 && (await menuOpen()); i++) await page.key('Escape');
await refusePick(from);
await afterMenu();

// Only his typing clears the still time. The picker that just opened is
// one cause it does not clear: m, /, "son" and Enter, all inside 300 ms.
await show('following');
await intoPanel();
await sleep(450);
const pickerOpens = page.whenTrue("(() => { const m = document.querySelector('.sp-menu'); return !!m && !m.hidden && m.getClientRects().length > 0; })()");
await page.key('m');
const openedAt = await pickerOpens;
from = s.posts.length;
await page.key('/', { unseen: true, at: openedAt + 40 });
await page.type('son', { unseen: true });
await page.key('Enter', { unseen: true, at: openedAt + 250 });
await sleep(150);
const justOpened = { sent: sentOptions(from), open: await menuOpen(), refused: (await refusals()) - refusedBefore, says: await toasts(), now: await searchNow() };
check('the picker that just opened is still refused: m, then /, "son" and Enter all inside 300 ms of its opening choose nothing, and the toast says the menu just opened or changed; the picker stays open with "son" in the field',
  openedAt != null && !justOpened.sent.length && justOpened.open && justOpened.refused === 1 && justOpened.now?.value === 'son' && same(justOpened.now?.models, ['Sonnet 5.5']), { openedAt, justOpened });

// A row slk drew anew is another: the same model under a new name, while
// he is in the field. Enter 100 ms after it shows is refused, and so is
// Enter 150 ms after the next such change with a letter typed in between.
for (let i = 0; i < 3 && (await menuOpen()); i++) await page.key('Escape');
await afterMenu();
await openPicker();
await page.key('/');
await page.type('son');
await untilItemStill();
const drawnAnew = (word) => page.whenTrue(`[...document.querySelectorAll('.sp-menu .sp-oi[data-option="model"]')].some((r) => r.textContent.includes(${JSON.stringify(word)}))`);
let anew = drawnAnew('(preview)');
state.session = FOLLOWING.replaceAll('Sonnet 5.5', 'Sonnet 5.5 (preview)');
s.push('session');
const anewAt = await anew;
from = s.posts.length;
await page.key('Enter', { unseen: true, at: anewAt + 100 });
await sleep(150);
const afterAnew = { sent: sentOptions(from), open: await menuOpen(), now: await searchNow() };
await untilItemStill();
anew = drawnAnew('(second preview)');
state.session = FOLLOWING.replaceAll('Sonnet 5.5', 'Sonnet 5.5 (second preview)');
s.push('session');
const anewAgainAt = await anew;
await page.type('n', { unseen: true });
await page.key('Enter', { unseen: true, at: anewAgainAt + 150 });
await sleep(150);
const afterTyped = { sent: sentOptions(from), open: await menuOpen(), now: await searchNow() };
await untilItemStill();
await page.key('Enter');
await sleep(200);
const anewRested = sentOptions(from);
check('a model slk draws anew while he is in the field is still refused: with "son" typed, Enter 100 ms after slk drew Sonnet 5.5 under a new name chooses nothing; so does Enter 150 ms after slk drew it anew again with a letter typed in between; once the row has stood still Enter chooses it',
  anewAt != null && !afterAnew.sent.length && afterAnew.open && same(afterAnew.now?.models, ['Sonnet 5.5 (preview)'])
    && anewAgainAt != null && !afterTyped.sent.length && afterTyped.open && afterTyped.now?.value === 'sonn' && same(afterTyped.now?.models, ['Sonnet 5.5 (second preview)']) && same(anewRested, ['model sonnet']),
  { anewAt, afterAnew, anewAgainAt, afterTyped, anewRested });
state.session = null;
for (let i = 0; i < 3 && (await menuOpen()); i++) await page.key('Escape');
await afterMenu();

// The pointer: a click in the field, on a model it leaves, and on its cap.
await openPicker();
await page.click('.sp-menu > .lfilter input');
const clicked = await searchNow();
const fivesLeft = page.whenTrue(`document.querySelectorAll('.sp-menu .sp-oi[data-option="model"]:not([hidden])').length === 2`);
await page.type('5.5');
const fivesAt = await fivesLeft;
const fives = await searchNow();
// The pointer's rule is as it was: a click on a row 100 ms after the
// search moved it under the pointer chooses nothing.
from = s.posts.length;
page.refusedPress('a click 100 ms after the search moved Haiku 5.5 under the pointer', { at: fivesAt == null ? null : fivesAt + 100 });
await page.mouse(...(await centre('.sp-menu .sp-oi[data-option="model"][data-value="haiku"]')), true);
await sleep(200);
const earlyClick = { sent: sentOptions(from), open: await menuOpen(), now: await searchNow() };
check('a click on Haiku 5.5 100 ms after the search moved it under the pointer chooses nothing, as before: only Enter in the field acts at once on what his typing left',
  fivesAt != null && !earlyClick.sent.length && earlyClick.open && earlyClick.now?.value === '5.5' && same(earlyClick.now?.models, ['Sonnet 5.5', 'Haiku 5.5']), { fivesAt, earlyClick, says: await toasts() });
from = s.posts.length;
await page.click('.sp-menu .sp-oi[data-option="model"][data-value="haiku"]');
await sleep(200);
const picked = await searchNow();
check('a click in the field puts the cursor there; "5.5" leaves Sonnet 5.5 and Haiku 5.5, and a click on Haiku 5.5 chooses it: the model is sent, the search is over and the cursor is on the picker',
  !!clicked && clicked.cursor && !!fives && same(fives.models, ['Sonnet 5.5', 'Haiku 5.5']) && same(sentOptions(from), ['model haiku']) && !!picked && picked.value === '' && !picked.cursor && picked.onMenu && same(picked.models, MODELS), { clicked, fives, picked, sent: sentOptions(from) });
await page.click('.sp-menu > .lfilter kbd:first-of-type');
const byCap = await searchNow();
await page.type('opus');
await page.click('.sp-menu > .lfilter kbd:last-of-type');
const capEsc = await searchNow();
check('a click on the field\'s cap is its key: on / it puts the cursor in the field, and on Esc, with "opus" typed, it clears the search and leaves the field, the picker still open',
  !!byCap && byCap.cursor && !!capEsc && capEsc.value === '' && !capEsc.cursor && capEsc.onMenu && same(capEsc.models, MODELS) && (await menuOpen()), { byCap, capEsc });
await closeMenu();

// / with the keyboard on an effort: the keyboard goes to the model with
// the check, among the rows the field narrows. Here that is Haiku 5.5,
// chosen by the click above and still on its way to slk (this page's slk
// answers no choice), which has the check while it is (markPicks).
await openPicker();
await page.key('ArrowRight');
await page.key('j');
const onEffort = await searchNow();
await page.key('/');
const fromEffort = await searchNow();
await page.type('5.5');
const fromEffortTyped = await searchNow();
await page.key('Escape');
await page.key('Escape');
await afterMenu();
check('/ with the keyboard on an effort (Extra high) puts the cursor in the field and the keyboard on the model with the check, Haiku 5.5, chosen before and on its way; "5.5" typed then leaves Sonnet 5.5 and Haiku 5.5 with the keyboard on the first',
  onEffort?.at === 'Extra high' && !!fromEffort && fromEffort.cursor && fromEffort.at === 'Haiku 5.5' && same(fromEffort.models, MODELS) && same(fromEffortTyped?.models, ['Sonnet 5.5', 'Haiku 5.5']) && fromEffortTyped.at === 'Sonnet 5.5' && !(await menuOpen()),
  { onEffort, fromEffort, fromEffortTyped });

// slk draws the rows anew while he is in the field: what he typed, its
// caret, the models it leaves and the keyboard's row all hold.
await openPicker();
await page.key('/');
await page.type('son');
await page.key('ArrowLeft');
const caret = () => js("document.querySelector('.sp-menu > .lfilter input').selectionStart");
const heldBefore = { now: await searchNow(), caret: await caret() };
const previewDrawn = page.whenTrue(`[...document.querySelectorAll('.sp-menu .sp-oi[data-option="model"]')].some((r) => r.textContent.includes('(preview)'))`);
state.session = FOLLOWING.replaceAll('Sonnet 5.5', 'Sonnet 5.5 (preview)');
s.push('session');
const previewAt = await previewDrawn;
await sleep(150);
const heldAfter = { now: await searchNow(), caret: await caret() };
await page.shot('session-chips-search-rows-drawn-anew.png');
state.session = null;
for (let i = 0; i < 3 && (await menuOpen()); i++) await page.key('Escape');
await afterMenu();
check('slk drawing the models anew with "son" in the field and the caret before its n keeps the text, the cursor and the caret, the one model left (under its new name) and the keyboard on it',
  previewAt != null && heldBefore.now?.value === 'son' && heldBefore.caret === 2 && heldAfter.now?.value === 'son' && heldAfter.now.cursor && heldAfter.caret === 2 && same(heldAfter.now.models, ['Sonnet 5.5 (preview)']) && heldAfter.now.at === 'Sonnet 5.5 (preview)', { heldBefore, heldAfter });

// The still time of a row slk drew counts from when the row is on
// screen, as the page's rule counts it, not from the draw. The page is
// kept busy for 250 ms from the draw on, so the row shows that much
// later: Enter 405 ms after the draw is inside the row's still time.
// lineSays is the key line's word while it shows; hush takes it away, so
// the next one read is the next one said.
const lineSays = () => js("(() => { const t = document.querySelector('.toast'); return t && !t.hidden && t.getClientRects().length ? t.title || t.textContent : ''; })()");
const hush = () => js('(slk.untoast(), true)');
await openPicker();
await page.key('/');
await page.type('son');
await untilItemStill();
const lateTest = `[...document.querySelectorAll('.sp-menu .sp-oi[data-option="model"]')].some((r) => r.textContent.includes('(late)'))`;
const lateDrawn = page.whenTrue(lateTest);
await js(`(() => { const o = new MutationObserver(() => { if (!(${lateTest})) return; o.disconnect(); const end = performance.now() + 250; while (performance.now() < end); }); o.observe(document.querySelector('.sp-menu'), { subtree: true, childList: true }); return true; })()`);
state.session = FOLLOWING.replaceAll('Sonnet 5.5', 'Sonnet 5.5 (late)');
s.push('session');
const lateAt = await lateDrawn;
from = s.posts.length;
await hush();
await page.type('n', { unseen: true });
await page.key('Enter', { unseen: true, at: lateAt + 405 });
await sleep(200);
const lateShownAt = await js(`slk.movedAt(document.querySelector('.sp-menu .sp-oi[data-option="model"][data-value="sonnet"]'))`);
const late = { sent: sentOptions(from), open: await menuOpen(), now: await searchNow(), drawnToShown: Math.round(lateShownAt - lateAt), says: await lineSays() };
state.session = null;
for (let i = 0; i < 3 && (await menuOpen()); i++) await page.key('Escape');
await afterMenu();
check('a model slk draws anew that comes on screen late (the page busy for 250 ms from the draw) is refused by when it showed, not by when it was drawn: "son" typed, the row drawn anew, "n" typed, and Enter 405 ms after the draw, under 400 ms after the row showed, chooses nothing and the toast says the menu just opened or changed',
  lateAt != null && late.drawnToShown >= 150 && !late.sent.length && late.open && late.now?.value === 'sonn' && late.now.at === 'Sonnet 5.5 (late)' && late.says.includes('The menu just opened or changed'), { lateAt, late });

// slk takes the keyboard's row out of the list while he searches: the
// keyboard goes to a model that is left, where what he typed puts it,
// and since slk put that row there Enter waits out its still time.
await openPicker();
await page.key('/');
await page.type('5.5');
await untilItemStill();
const onSonnet = (await searchNow())?.at;
const sonnetGone = page.whenTrue(`!document.querySelector('.sp-menu .sp-oi[data-option="model"][data-value="sonnet"]')`);
const SONNET_ROW = '<button type="button" class="sp-oi" role="menuitemradio" data-option="model" data-value="sonnet" aria-checked="false"><span class="sp-oil">Sonnet 5.5</span></button>';
state.session = FOLLOWING.replace(SONNET_ROW, '');
s.push('session');
const goneAt = await sonnetGone;
from = s.posts.length;
await hush();
await page.key('Enter', { unseen: true, at: goneAt + 60 });
await sleep(150);
const afterGone = { now: await searchNow(), sent: sentOptions(from), says: await lineSays(), line: await keyLine() };
await untilItemStill();
await page.key('Enter');
await sleep(200);
const goneRested = sentOptions(from);
state.session = null;
for (let i = 0; i < 3 && (await menuOpen()); i++) await page.key('Escape');
await afterMenu();
check('slk taking Sonnet 5.5 out of the list, with "5.5" typed and the keyboard on it, puts the keyboard on Haiku 5.5, the model left: Enter 60 ms after is refused with the menu\'s toast, since slk put the row there, and Enter once the row has stood still chooses it',
  FOLLOWING.includes(SONNET_ROW) && goneAt != null && onSonnet === 'Sonnet 5.5' && same(afterGone.now?.models, ['Haiku 5.5']) && afterGone.now.at === 'Haiku 5.5' && !afterGone.sent.length && afterGone.says.includes('The menu just opened or changed') && afterGone.line.includes('↵ Choose') && same(goneRested, ['model haiku']),
  { goneAt, onSonnet, afterGone, goneRested });

// The keyboard in the mode's list does not search: its row has no /.
await intoPanel();
await sleep(450);
await page.key('p');
await until(menuOpen);
const modeLine = await keyLine();
await page.key('/');
const noSearch = await js("!document.activeElement?.closest?.('.lfilter') && document.querySelector('.sp-menu .sp-modes')?.hidden === false");
check('with the keyboard in the mode\'s list the key line names Move, Choose and Esc Close and no / Search, and / there does nothing: the picker stays open with the list shown, and the search field does not take the cursor',
  modeLine.length === 3 && /Move/.test(modeLine[0]) && /Choose/.test(modeLine[1]) && /Esc/.test(modeLine[2]) && /Close/.test(modeLine[2]) && noSearch && (await menuOpen()), { modeLine, noSearch });
await closeMenu();

// ---------- Default is the word beside a row ----------
// Default is no model and no level: one row per model and per level, and
// the one a session with nothing named runs has the word Default beside
// its name, quiet. That row sends "default". Where slk was not told the
// level (Haiku here), or the models (the "unnamed" fixture), the row
// Default stays.
// rowsOf is option's rows as they show: the name, the word beside it in
// brackets, and a check.
const rowsOf = (option) => js(`[...document.querySelectorAll('.sp-menu .sp-oi[data-option="${option}"]')].filter((r) => r.getClientRects().length).map((r) => {
  const tag = r.querySelector('.sp-otag');
  return r.querySelector('.sp-oil').textContent.trim() + (tag && tag.getClientRects().length ? ' [' + tag.textContent + ']' : '') + (r.getAttribute('aria-checked') === 'true' ? ' ✓' : ''); })`);
const pickerBefore = async (name) => {
  await prestartOf(name);
  await page.key('m');
  await until(menuOpen);
  await untilItemStill();
};
await closeMenu();
await pickerBefore('effort-none-named');
const none = { models: await rowsOf('model'), efforts: await rowsOf('effort'), chip: await chipSays(MODEL), at: await js("document.querySelector('.sp-menu .sp-oi.at .sp-oil')?.textContent.trim()") };
await page.shot('session-chips-default-none-chosen.png');
check('with no model and no effort named beyond Opus 5.6: one row per model, Fable 5.2 with Default beside it and no row called Default; no level called Default either, the check is on Medium, the level Opus 5.6 runs at then, with Default beside it; the chip says Opus 5.6 Medium',
  same(none.models, ['Opus 5.6 ✓', 'Sonnet 5.5', 'Haiku 5.5', 'Fable 5.2 [Default]']) && same(none.efforts, ['Low', 'Medium [Default] ✓', 'High', 'Extra high', 'Max']) && none.chip.name === 'Opus 5.6' && same(none.chip.also, ['effort Medium']) && none.at === 'Opus 5.6', none);
// The word is beside the name, not in it: quiet, between the name and the
// check's place, on the name's line; the name is as wide as with no word.
const tagAt = await js(`(() => {
  const row = document.querySelector('.sp-menu .sp-oi[data-option="effort"][data-value="default"]'), plain = document.querySelector('.sp-menu .sp-oi[data-option="effort"][data-value="high"]');
  const name = row.querySelector('.sp-oil').getBoundingClientRect(), tag = row.querySelector('.sp-otag'), t = tag.getBoundingClientRect(), r = row.getBoundingClientRect();
  const mark = getComputedStyle(row, '::after'), ink = (el) => getComputedStyle(el).color;
  const muted = document.createElement('i'); muted.style.color = 'var(--ink-muted)'; row.append(muted); const quiet = ink(muted); muted.remove();
  return { afterName: t.left >= name.right, beforeCheck: r.right - t.right >= parseFloat(mark.width), oneLine: Math.abs((t.top + t.bottom) / 2 - (name.top + name.bottom) / 2) <= 1.5, inRow: t.right <= r.right && t.left >= r.left,
    quiet: ink(tag) === quiet && ink(tag) !== ink(row.querySelector('.sp-oil')), sameEdge: Math.abs(name.left - plain.querySelector('.sp-oil').getBoundingClientRect().left) < 0.5,
    whole: tag.scrollWidth <= tag.clientWidth + 1 }; })()`);
check('the word Default is beside the level\'s name: after it, before the check\'s place, on its line, inside the row, whole, in the quiet ink and not the name\'s; the name starts where the other levels\' do',
  tagAt.afterName && tagAt.beforeCheck && tagAt.oneLine && tagAt.inRow && tagAt.quiet && tagAt.sameEdge && tagAt.whole, tagAt);
// The row with the word sends "default", and the chip says the name.
await page.key('j');
await page.key('j');
await page.key('j');
const onFable = await js("document.querySelector('.sp-menu .sp-oi.at .sp-oil')?.textContent.trim()");
await untilItemStill();
from = s.posts.length;
await page.key('Enter');
await sleep(150);
const fableChosen = { sent: sentOptions(from), chip: await chipSays(MODEL), models: await rowsOf('model') };
check('Enter on Fable 5.2, the row with Default beside it, sends model default, and the chip says Fable 5.2, not Default',
  onFable === 'Fable 5.2' && same(fableChosen.sent, ['model default']) && fableChosen.chip.name === 'Fable 5.2' && fableChosen.chip.onItsWay, { onFable, fableChosen });
await closeMenu();
// The check already on the level with the word: Enter there sends nothing.
await pickerBefore('effort-none-named');
await page.key('ArrowRight');
const onLevel = await js("document.querySelector('.sp-menu .sp-oi.at .sp-oil')?.textContent.trim()");
await untilItemStill();
from = s.posts.length;
await page.key('Enter');
await sleep(150);
const sameLevel = sentOptions(from);
check('from the model, → puts the keyboard on Medium, the level with the check; Enter there sends nothing', onLevel === 'Medium' && !sameLevel.length, { onLevel, sameLevel });
await closeMenu();
// A level chosen: the check is on it, and Default stays beside the
// level the model would run at. Enter on that one sends default, while
// the session runs as before a start: slk keeps default for the thread,
// and the claude host names the level to claude (host.py's set_option).
await openPicker();
const levelChosen = { models: await rowsOf('model'), efforts: await rowsOf('effort'), chip: await chipSays(MODEL) };
await page.shot('session-chips-default-level-chosen.png');
await page.key('ArrowRight');
await page.key('k');
const upOne = await js("document.querySelector('.sp-menu .sp-oi.at .sp-oil')?.textContent.trim()");
await untilItemStill();
from = s.posts.length;
await page.key('Enter');
await sleep(150);
const backToDefault = { sent: sentOptions(from), chip: await chipSays(MODEL) };
check('a session running Opus 5.6 at High: the check is on High, Default is beside Medium, and the chip says Opus 5.6 High; Enter on Medium sends effort default, as before a start (the claude host names the level to claude), and the chip says Opus 5.6 Medium on its way',
  same(levelChosen.efforts, ['Low', 'Medium [Default]', 'High ✓', 'Extra high', 'Max']) && same(levelChosen.models, ['Opus 5.6 ✓', 'Sonnet 5.5', 'Haiku 5.5', 'Fable 5.2 [Default]']) && same(levelChosen.chip.also, ['effort High'])
    && upOne === 'Medium' && same(backToDefault.sent, ['effort default']) && same(backToDefault.chip.also, ['effort Medium']) && backToDefault.chip.onItsWay, { levelChosen, upOne, backToDefault });
await closeMenu();
await refusePick(from);
// Before a start, with High chosen: the same rows, and Enter on Medium
// sends default, so the thread follows the model's own level again.
await pickerBefore('prestart');
const nextChosen = { efforts: await rowsOf('effort') };
await page.key('ArrowRight');
await page.key('k');
await untilItemStill();
from = s.posts.length;
await page.key('Enter');
await sleep(150);
nextChosen.sent = sentOptions(from);
nextChosen.chip = await chipSays(MODEL);
check('before a start with High chosen on Opus 5.6: Enter on Medium, the level with Default beside it, sends effort default, and the chip says Opus 5.6 Medium on its way',
  same(nextChosen.efforts, ['Low', 'Medium [Default]', 'High ✓', 'Extra high', 'Max']) && same(nextChosen.sent, ['effort default']) && same(nextChosen.chip.also, ['effort Medium']) && nextChosen.chip.onItsWay, nextChosen);
await closeMenu();
// A model whose level slk was not told (one the claude host has no level
// for: newer than its own table, and no session ran it with no level
// named): the row Default stays, with the check, and the chip names no
// level.
await pickerBefore('effort-not-known');
const notKnown = { models: await rowsOf('model'), efforts: await rowsOf('effort'), chip: await chipSays(MODEL) };
await page.shot('session-chips-default-level-not-known.png');
check('on Haiku 6.1, a model the host has no level for: the effort keeps its row Default, with the check and no word beside any level, and the chip says Haiku 6.1 and no level',
  same(notKnown.efforts, ['Default ✓', 'Low', 'Medium', 'High', 'Extra high', 'Max']) && same(notKnown.models, ['Opus 5.6', 'Sonnet 5.5', 'Haiku 6.1 ✓', 'Fable 5.2 [Default]']) && notKnown.chip.name === 'Haiku 6.1' && !notKnown.chip.also.length, notKnown);
await closeMenu();
// Before any session listed the models: Default's model is not known,
// so its row stays, by that word alone.
await pickerBefore('unnamed');
const unnamed = { models: await rowsOf('model'), efforts: await rowsOf('effort') };
check('before Claude Code listed its models: the model keeps its row Default, first, and no row has the word beside it', same(unnamed.models, ['Default', 'Opus ✓', 'Sonnet', 'Haiku', 'Fable']) && unnamed.efforts[0] === 'Default', unnamed);
await closeMenu();
// The search reads the word too: "def" finds the model Default runs.
await openPicker();
await page.key('/');
await page.type('def');
const byWord = await searchNow();
check('"def" in the search leaves Fable 5.2, the model with Default beside it, with the keyboard on it', !!byWord && same(byWord.models, ['Fable 5.2']) && byWord.at === 'Fable 5.2', byWord);
for (let i = 0; i < 3 && (await menuOpen()); i++) await page.key('Escape');
await afterMenu();
// A panel at its narrowest (360 px): the effort's column still holds its
// level with the word, and in the models' column, too narrow for a name
// with the word, the word gives way and the name is whole.
await narrow(360);
await pickerBefore('effort-none-named');
const tight = { models: await rowsOf('model'), efforts: await rowsOf('effort'),
  cut: await js("[...document.querySelectorAll('.sp-menu .sp-mc .sp-oi > .sp-oil')].filter((l) => l.scrollWidth > l.clientWidth + 1 || l.textContent.endsWith('…')).map((l) => l.textContent)"),
  inside: await js("(() => { const m = document.querySelector('.sp-menu').getBoundingClientRect(); return [...document.querySelectorAll('.sp-menu .sp-otag')].filter((t) => t.getClientRects().length).every((t) => t.getBoundingClientRect().right <= m.right && t.scrollWidth <= t.clientWidth + 1); })()") };
await page.shot('session-chips-default-narrow-panel.png');
check('in a panel 360 px wide no name of the picker is cut: Medium keeps Default beside it, whole, and Fable 5.2, whose row has no room for both, is the name alone',
  same(tight.efforts, ['Low', 'Medium [Default] ✓', 'High', 'Extra high', 'Max']) && same(tight.models, ['Opus 5.6 ✓', 'Sonnet 5.5', 'Haiku 5.5', 'Fable 5.2']) && !tight.cut.length && tight.inside, tight);
await closeMenu();
await wide();
// The chip of a thread with nothing named, the picker closed.
await prestartOf('effort-none-named');
await page.shot('session-chips-default-chip.png');

done();
// page-test: areas=session
