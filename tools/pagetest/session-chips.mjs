// The chips of the Claude Code panel's box and what a press on them
// shows (session.js, session.css), in the t3 look. A chip that opens a
// menu ends in a chevron, 12 px, and the words a running session set at
// its start have none. A chip under the pointer has a ground and an
// edge, one with the keyboard's focus the blue ring. A press on a chip
// or on the box's round buttons goes one step further than the pointer
// over it, the same way, so a pressed control is never paler than one at
// rest. A choice shows on its chip at once, in the item's words, dim
// until slk draws the chip again or refuses; each chip has its own, and
// a refusal says what the option still is. With an ask open and words
// typed the foot row's left says what Enter does with them. A box too
// narrow for its controls drops the chevrons first, and cuts a long
// model name at a word's end, as the picker's row does. The model's
// picker is flush with the box where the box is narrower than it; in a
// window too short for it whole its lists scroll and the speed's row
// stays whole at its foot, the lists' headings stay at its top, and an
// arrow stands at each edge that hides rows; a click on an arrow shows
// the next hidden row and chooses nothing. A menu over the chips under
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
// the fixture name draws it, with the keys in it.
const prestartOf = async (name) => {
  if (await panelShows()) await page.asReader(`(slk.session.toggle(${JSON.stringify(OPEN)}), true)`);
  await show(name);
  await page.endHold();
  await toThread();
  if (!(await panelShows())) await page.key('s');
  await until(() => js(`!!document.querySelector('#session [data-action="start-session"]')`));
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
check('a running session: the model\'s chip and the mode\'s, which open a menu, each end in a 12 px chevron after their words; Where and Chrome, set at start, are plain words with none',
  JSON.stringify(cs) === JSON.stringify(['model opens 12x12 last', 'mode opens 12x12 last', 'where set none', 'chrome set none']), cs);
await show('stopped');
await intoPanel();
cs = chevrons(await chipsNow());
check('a stopped session: all four are chips that open, and each ends in the chevron',
  JSON.stringify(cs) === JSON.stringify(['model opens 12x12 last', 'mode opens 12x12 last', 'where opens 12x12 last', 'chrome opens 12x12 last']), cs);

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
await page.asReader(`(document.querySelector(${JSON.stringify(MODE)}).focus(), true)`);
const chipFocus = await drawnAs(MODE);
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

// ---------- A choice shows on its chip at once ----------
// chipSays is a chip's words as drawn, whether it shows a choice on its
// way (dim), and the element, by a mark the check leaves on it.
const chipSays = (sel) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); const was = e.dataset.was || ''; return { name: e.querySelector('b').textContent, also: [...e.querySelectorAll('.sp-also')].map((a) => a.dataset.option + ' ' + a.textContent + (a.querySelector('svg') ? ' with its shape' : '')),
  onItsWay: e.getAttribute('aria-busy') === 'true', dim: Number(getComputedStyle(e).opacity) < 1, was }; })()`);
const markChip = (sel) => js(`(document.querySelector(${JSON.stringify(sel)}).dataset.was = 'marked', true)`);
const itemSays = (option, value) => js(`document.querySelector('.sp-menu .sp-oi[data-option="${option}"][data-value="${value}"] .sp-oil').textContent`);
const FOLLOWING = fx('following', 'session');
// asPlan is the part slk draws once the session runs in Plan.
const asPlan = (html, label) => html.replace('aria-label="Mode: Auto"', `aria-label="Mode: ${label}"`).replace('<b>Auto</b>', `<b>${label}</b>`)
  .replace('data-option="mode" data-value="plan" aria-checked="false"', 'data-option="mode" data-value="plan" aria-checked="true"').replace('data-option="mode" data-value="auto" aria-checked="true"', 'data-option="mode" data-value="auto" aria-checked="false"');
await show('following');
await page.endHold();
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
check('a mode chosen while the session runs: before slk draws anything the mode\'s chip says the choice, dim as what is on its way, the menu is closed, and one set-session-option went',
  plan === 'Plan' && chip.name === plan && chip.onItsWay && chip.dim && chip.was === 'marked' && !(await menuOpen()) && sent.length === 1 && sent[0].option === 'mode' && sent[0].value === 'plan', { plan, chip, sent });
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
check('slk draws the session in the mode chosen: the chip is slk\'s own, a new one, not dim', chip.name === plan && !chip.onItsWay && !chip.dim && chip.was === '', chip);
// A choice slk refuses: the chip goes back to what slk drew.
await closeMenu();
await page.endHold();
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
await page.endHold();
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
await page.endHold();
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
await page.endHold();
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
  const box = document.querySelector('#session .sp-boxrow').getBoundingClientRect(), all = [...row.querySelectorAll('.sp-opt, .sp-send, .sp-int')].filter((e) => e.getClientRects().length).map((e) => e.getBoundingClientRect());
  return { step: Number(row.dataset.tight), chevrons: on('.sp-opens'), effort: on('.sp-also[data-option="effort"]'), mode: on('.sp-opt[data-option="mode"] b'), inside: all.every((r) => r.left >= box.left - 0.5 && r.right <= box.right + 0.5) && all.slice(1).every((r, i) => r.left >= all[i].right - 0.5),
    name: row.querySelector('.sp-opt[data-option="model"] b').textContent, cut: (() => { const b = row.querySelector('.sp-opt[data-option="model"] b'); return b.scrollWidth > b.clientWidth; })() }; })()`);
await show('bypass-running');
await page.endHold();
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
await page.endHold();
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
check('wide again, the chip says the name whole, with the effort\'s word and the mode\'s name beside it', wholeName.name === WHOLE && !wholeName.cut && wholeName.effort === 1 && wholeName.mode === 1 && wholeName.inside, wholeName);

// ---------- The model's picker and the box's edges ----------
// lies is the open picker beside the box: its width, the box's, and how
// far its two edges are from the box's.
const lies = () => js(`(() => { const m = document.querySelector('.sp-menu').getBoundingClientRect(), box = document.querySelector('#session .sp-boxrow').getBoundingClientRect();
  return { width: Math.round(m.width), box: Math.round(box.width), left: Math.round(10 * (m.left - box.left)) / 10, right: Math.round(10 * (box.right - m.right)) / 10 }; })()`);
const lay = {};
for (const [w, h] of [[1440, 900], [760, 900], [960, 600]]) {
  await page.size(w, h);
  await show('following');
  await page.endHold();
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
await page.endHold();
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
// each of its two lists its heading's place, how far it scrolled and its
// arrows.
const shortPicker = () => js(`(() => { const m = document.querySelector('.sp-menu'), r = m.getBoundingClientRect(), sp = m.querySelector('.sp-mc:nth-child(n+3)').getBoundingClientRect(), at = m.querySelector('.sp-oi.at'), a = at.getBoundingClientRect();
  const lists = [...m.querySelectorAll('.sp-mc:nth-child(-n+2)')].map((l) => { const h = l.querySelector('.sp-ml'), hr = h.getBoundingClientRect();
    return { name: h.textContent, head: Math.round(hr.top - r.top), scrolls: l.scrollHeight > l.clientHeight + 1, scrolled: Math.round(l.scrollTop), ...(${arrows})(l, hr.bottom, sp.top, l.contains(at) ? a : null) }; });
  const under = Math.max(...[...m.querySelectorAll('.sp-mc:nth-child(-n+2) .sp-ml')].map((h) => h.getBoundingClientRect().bottom));
  return { inWindow: r.top >= 0 && r.bottom <= innerHeight && m.scrollHeight <= m.clientHeight + 1, speed: sp.top >= r.top - 0.5 && Math.abs(r.bottom - sp.bottom) <= 1.5 ? 'whole at the foot' : 'cut or not at the foot',
    at: at.dataset.option + ' ' + at.dataset.value + (a.top >= under - 0.5 && a.bottom <= sp.top + 0.5 ? ' whole' : ' cut'), model: lists[0], effort: lists[1] }; })()`);
await page.size(960, 380);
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
check('the model\'s picker in a 960x380 window is whole in it, the speed\'s row whole at its foot all the while: the keyboard\'s row is whole between the headings and it on the model list\'s last row, on the effort list\'s last and, round to its first, on its first',
  shortAt.map((x) => `${x.inWindow} ${x.speed} ${x.at}`).join(' | ') === [['model', 'fable'], ['effort', 'max'], ['effort', 'default']].map(([o, v]) => `true whole at the foot ${o} ${v} whole`).join(' | '), shortAt);
check('there the headings Model and Effort stay at the picker\'s top, and the list too long for the room scrolls on its own under its heading: the effort\'s scrolled for Max and came back for its first row, the models\', which fits, never moved',
  shortAt.every((x) => x.model.name === 'Model' && x.effort.name === 'Effort' && x.model.head === 5 && x.effort.head === 5 && x.effort.scrolls && !x.model.scrolls && x.model.scrolled === 0) && shortAt[1].effort.scrolled > 8 && shortAt[0].effort.scrolled === 0 && shortAt[2].effort.scrolled === 0, shortAt);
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
await page.endHold();
await intoPanel();
await narrow(360);
await sleep(200);
const under = { Where: await overFolder('W'), Chrome: await overFolder('b') };
await wide();
check('under a 360 px box the folder is on a line of its own over Where and Chrome, and the menu of each covers that line whole, not through its letters',
  Object.values(under).every((o) => o.twoLines && (o.covers >= o.ofLine - 0.5 || o.covers <= 0.5)), under);

// The mode's menu in that short window: one list, the same way.
await page.size(960, 380);
await show('stopped');
await page.endHold();
await intoPanel();
await page.key('p');
await until(menuOpen);
const oneList = async () => js(`(() => { const m = document.querySelector('.sp-menu'), r = m.getBoundingClientRect(), h = m.querySelector('.sp-ml').getBoundingClientRect(), a = m.querySelector('.sp-oi.at').getBoundingClientRect();
  return { scrolls: m.scrollHeight > m.clientHeight + 1, head: Math.round(h.top - r.top), at: a.top >= h.bottom - 0.5 && a.bottom <= r.bottom + 0.5 ? 'whole' : 'cut', scrolled: Math.round(m.scrollTop), ...(${arrows})(m, h.bottom, r.bottom - 1, a) }; })()`);
const modeAt = [await oneList()];
await page.key('j');
modeAt.push(await oneList());
await page.key('j');
modeAt.push(await oneList());
check('the mode\'s menu in a 960x380 window scrolls the same way: its heading stays at its top, the keyboard\'s row is whole under it and clear of the arrows on Auto, on Bypass permissions and, round, on Ask first, with an arrow at each edge that hides rows and at no other',
  modeAt.every((x) => x.scrolls && x.head === 5 && x.at === 'whole' && x.clear && (x.above === '▴') === x.hidAbove && (x.below === '▾') === x.hidBelow) && modeAt[1].scrolled > modeAt[2].scrolled && modeAt[1].below === '' && modeAt[2].above === '', modeAt);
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

// ---------- What Enter does while a turn runs ----------
// keyLine is the key line's hints; note the left of the box's foot row.
const keyLine = () => js("[...document.querySelectorAll('#hints > *')].map((h) => h.textContent.trim())");
const notes = () => js("[...document.querySelectorAll('#session .sp-boxfoot .sp-does')].filter((d) => d.getClientRects().length).map((d) => d.textContent.trim())");
await show('working');
await page.endHold();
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
await page.endHold();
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
// the row under an arrow (Bypass permissions, in the mode's menu of a
// short window) is never chosen by a pointer.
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
await page.size(960, 380);
await show('stopped');
await page.endHold();
await intoPanel();
await page.key('p');
await until(menuOpen);
await untilItemStill();
const modeDown = await onArrow('.sp-menu', 'below');
// The arrow's click brought the last row, Bypass permissions, whole
// under the pointer: a second click at once is a click on a row that
// just moved.
from = s.posts.length;
page.refusedPress('a click 100 ms after the arrow brought a row under the pointer', { at: modeDown.at == null ? null : modeDown.at + 100 });
if (modeDown.was) await page.mouse(...modeDown.was.below, true);
await sleep(200);
const twice = { open: await menuOpen(), sent: posts(from).map((p) => `${p.option} ${p.value}`) };
// Rested, the row takes the click.
from = s.posts.length;
if (modeDown.now) await page.mouse(...modeDown.now.last, true);
await sleep(200);
const rested = posts(from).map((p) => `${p.option} ${p.value}`);
state.outcomes.push([posts(from)[0]?.id, 'refused', 'Not in this check (an invented refusal).']);
s.push('outcomes');
await until(async () => !(await chipSays(MODE)).onItsWay);
await closeMenu();
await page.key('p');
await until(menuOpen);
await page.key('j');
await untilItemStill();
const modeUp = await onArrow('.sp-menu', 'above');
await closeMenu();
await page.size(960, 350);
await prestartOf('fast-on');
await page.key('m');
await until(menuOpen);
await untilItemStill();
const effortDown = await onArrow('.sp-menu .sp-mc:nth-child(2)', 'below');
const modelUp = await onArrow('.sp-menu .sp-mc:nth-child(1)', 'above');
check('a click on a list\'s arrow chooses nothing, leaves the menu open and shows the next row the arrow hid: the arrow down of the mode\'s menu in a 960x380 window, which stands over Bypass permissions, and its arrow up; in the model\'s picker at 960x350 the arrow down of the effort\'s list and the arrow up of the models\'',
  [modeDown, modeUp, effortDown, modelUp].every(tookNothing) && modeDown.now.lastWhole && !modeDown.now.down, { modeDown, modeUp, effortDown, modelUp });
check('a second click 100 ms after the arrow\'s, on the row it brought under the pointer (Bypass permissions), chooses nothing; the row, whole and rested, takes a click',
  modeDown.at != null && twice.open && !twice.sent.length && JSON.stringify(rested) === '["mode bypassPermissions"]', { twice, rested });
await closeMenu();
await page.size(1440, 900);

// ---------- Two choices on their way, and what a refusal says ----------
// Each chip has its own choice on its way: a refusal of the first puts
// back that chip and leaves the other. The refusal ends with what the
// option still is.
const toasts = () => js("[...document.querySelectorAll('.toast')].map((t) => t.title || t.textContent).join(' | ')");
await show('following');
await page.endHold();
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
await page.endHold();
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
  await page.endHold();
  return ok;
};
const elsewhere = (await inTeam('T2', asPlan(FOLLOWING, 'Plan'))) && (await chipSays(MODE)).name === 'Plan';
state.outcomes.push([pair[0]?.id, 'refused', 'Not on that thread (an invented refusal).']);
s.push('outcomes');
await until(async () => (await toasts()).includes('Not on that thread'));
const fromAfar = (await toasts()).split(' | ').find((t) => t.includes('Not on that thread')) || '';
check('a refusal of a choice made on one thread that arrives with another thread\'s panel showing says slk\'s reason alone, not what that thread\'s mode is', elsewhere && fromAfar === 'Not on that thread (an invented refusal).', { elsewhere, fromAfar });
await inTeam('T1', null);

// ---------- An interrupt the turn outlives ----------
// The wait for an interrupted turn to end has a bound, 10 s: after it x
// and the button take a press again.
const pendingNow = async () => ({ ...(await js("(() => { const b = document.querySelector('#session .sp-send'); return { busy: b.getAttribute('aria-busy') === 'true', title: b.title, box: document.getElementById('session-box').placeholder }; })()")), line: await keyLine() });
await show('working');
await page.endHold();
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

done();
