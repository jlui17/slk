// The Claude Code panel's options (session.js, sessionoptions.go;
// docs/fork.md, "The session's options"), in the t3 look at 1440 px, as
// T3 Code's composer has its own: in the box's foot row a chip for the
// model with its effort and one for the permission mode, each its value
// alone (its noun and its key are in its title and its aria-label), with
// "Next session" at the row's left once the session stopped; under the
// box the folder, then where it runs and Chrome, in plain words while a
// session runs ("set at start" said once, after Where). The model's
// picker lists the models and the efforts side by side, as T3 Code's
// model picker: ← and → move between them, a model chosen keeps the
// picker open on its effort. Its foot row is the speed: Standard or Fast
// (which says its price) for a model Claude Code lists with fast mode,
// "This model has no fast mode." for one without, what a running session
// runs at; with Fast chosen the chip says Fast with a bolt and Start
// names it. The thread's choice has a check at its row's end.
// m, p, W and b in the panel open each option's menu, a layer (e and
// w, the sidebar's settle and snooze, open none and do nothing there),
// that takes the cursor; j, k, Enter, a click and Esc work in it. A
// choice acts only on an item that has held still, so a key as the menu
// opens or as slk draws it again changed chooses nothing; a key typed in
// the box opens nothing; a key in a menu answers no ask; a name the page
// does not offer (dontAsk) is never sent. Bypass permissions is the last
// mode, offered while no session runs, with the warning triangle
// wherever it is named: chosen, the panel says what it means once, where
// the reader acts, and a start names it; a stopped session that ran in
// it shows the thread's own mode, and its card says Continue resumes it
// so. The box, the foot and the card's buttons stay on screen in a short
// window; one left edge in the box and under it; a menu is a popover
// 6 px over its chip, inside the panel, whole between the thread's
// header and its chip or scrolling inside itself; a hint on the key line
// is whole or gone at every width. A model reads as the name Claude
// Code gave its alias ("Opus 5.6"; Default is the word beside the model
// it runs), and as the plain alias while slk has no list. The parts are fixture/session
// (internal/ui's TestSessionPageFixtures). Every name is invented.
//
//   node tools/pagetest/session-options.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { lookOf, stub, browser, check, done, sleep, fixture } from './lib.mjs';

const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const fx = (st, n) => read('session', st, `${n}.html`);
const OPEN = quiet('thread-state').match(/data-thread="([^"]*)"/)[1];
const [CH, TS] = OPEN.split('/');
const TARGET = ['channel', 'id', 'message', 'place', 'team', 'thread', 'type'];

// then is the part slk draws once it has read the thread's options.
const state = { name: 'following', session: null, outcomes: [], refuseRead: '', then: 'prestart' };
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
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
    // slk reads the thread's options: the panel before a first session
    // then shows them with Start (fixture "prestart"), or says why not.
    if (b.type === 'read-session-options') {
      if (state.refuseRead) {
        state.outcomes.push([b.id, 'refused', state.refuseRead]);
        s.push('outcomes');
        return;
      }
      if (state.name === 'reading') {
        state.name = state.then;
        s.push('session');
      }
    }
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
  const ok = await until(() => js(`(document.querySelector('#thread > .msgs')?.dataset.thread ?? '') === ${JSON.stringify(OPEN)} && !!document.querySelector('#session .sp-opts')`));
  await sleep(250);
  return ok;
};
const intoPanel = async () => {
  await page.asReader('(slk.session.leave(), slk.pinnedList.leave(), slk.list.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)');
  await page.key('l');
};
const posts = (from) => s.posts.slice(from).filter((p) => /session/.test(p.type));
const targetAnd = (p, ...fields) => JSON.stringify(Object.keys(p).sort()) === JSON.stringify([...TARGET, ...fields].sort()) && p.team === 'T1' && p.channel === CH && p.thread === TS && p.message === '';
// row is the session's controls as the reader reads them, in order: what
// the box's foot row says ("Next session"), its chips (the model, the
// mode), then the chips under the box (where it runs, Chrome). A chip
// says its value; chips is what each chip's aria-label and title say (its
// noun, its value, its key), and how many key caps it draws (none).
const row = () => js(`[...document.querySelectorAll('#session .sp-says .sp-next, #session .sp-opt')].filter((e) => e.getClientRects().length).map((e) => [...e.childNodes].map((n) => n.textContent.trim()).filter(Boolean).join(' '))`);
const chips = () => js(`[...document.querySelectorAll('#session .sp-opt')].filter((e) => e.getClientRects().length).map((e) => ({ label: e.getAttribute('aria-label'), title: e.title, caps: e.querySelectorAll('kbd').length, in: e.closest('.sp-boxrow') ? 'box' : e.closest('.sp-foot') ? 'foot' : '' }))`);
// setAt is how the line under the box says what was set at start: the
// words it shows (says: the folder, the age, each chip with its noun),
// the title of each chip that opens nothing, how many of those draw the
// chevron of one that opens, and whether the folder and the chips are on
// one line. setOnce: "set at start" is in each title and nowhere in the
// line's words (three dim phrases there read as three values), and no
// such chip has the chevron.
const setAt = () => js(`(() => { const f = document.querySelector('#session .sp-foot'), fixed = [...f.querySelectorAll('.sp-opt[data-fixed]')].filter((e) => e.getClientRects().length);
  const mid = (e) => { const r = e.getBoundingClientRect(); return (r.top + r.bottom) / 2; };
  return { says: f.textContent.replace(/\\s+/g, ' ').trim(), titles: fixed.map((e) => e.title), chevrons: fixed.filter((e) => e.querySelector('.sp-opens')).length, oneLine: Math.abs(mid(f.querySelector('.sp-in')) - mid(f.querySelector('.sp-places'))) < 2 }; })()`);
const setOnce = (f) => !f.says.includes('set at start') && f.titles.length > 0 && f.titles.every((t) => / is set at start$/.test(t)) && !f.chevrons;
// menu is the open menu: its option, items with the checked one marked
// and the keyboard's, whether it is the top layer and has the cursor.
const menu = () => js(`(() => { const m = document.querySelector('.sp-menu'); return { open: !m.hidden && !!m.getClientRects().length, top: slk.top()?.name || '', cursor: document.activeElement === m || m.contains(document.activeElement),
  label: m.querySelector('.sp-ml')?.textContent || '', items: [...m.querySelectorAll('.sp-oi')].map((i) => (i.dataset.option === m.querySelector('.sp-oi').dataset.option ? '' : i.dataset.option + ':') + i.dataset.value + (i.getAttribute('aria-checked') === 'true' ? '*' : '') + (i.classList.contains('at') ? '<' : '')) }; })()`);
const toasts = () => js("[...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | ')");
// toastSaid is the last toast, whole (the key line may cut its words).
const toastSaid = () => js("document.querySelector('.toast').title");
// What slk says of a start it refuses because the row changed
// (startChanged, internal/ui); the page says the same of one it refuses.
const START_CHANGED = "The thread's options changed as it started, so nothing was started. Look at them, then start again.";
// saysPlainly waits until the toast shows with those words and says, of
// that one look at the page, that it is a plain one: no kind, so not in
// the amber of a refusal or of the Bypass warning. A toast shows for 4 s
// and keeps its words after: its kind read after a picture, on a busy
// machine, was read from a toast that had left.
const saysPlainly = (text) => until(() => js(`(() => { const t = [...document.querySelectorAll('.toast')].find((x) => x.getClientRects().length); return !!t && t.textContent.includes(${JSON.stringify(text)}) && !t.dataset.kind; })()`));
// hintUnder is the box's hint when the open menu lies over the box and
// the hint still shows ('' when it does not): a popover over half a
// sentence reads as a cut one.
const hintUnder = () => js(`(() => { const f = document.getElementById('session-box'), m = document.querySelector('.sp-menu').getBoundingClientRect(), b = f.getBoundingClientRect();
  return b.left < m.right && m.left < b.right && b.top < m.bottom && m.top < b.bottom && !f.value && f.placeholder ? f.placeholder : ''; })()`);
// lies is where the open menu lies wrongly: not 6 px over its own chip,
// out of the window, off the panel, or over the thread's header.
const lies = () => js(`(() => { const m = document.querySelector('.sp-menu').getBoundingClientRect(), out = [];
  const btn = document.querySelector('#session .sp-opt[aria-expanded="true"]')?.getBoundingClientRect();
  if (!btn || Math.abs(btn.top - m.bottom - 6) > 0.5) out.push('not 6 px over its own chip: ' + (btn ? Math.round(10 * (btn.top - m.bottom)) / 10 : 'no chip'));
  if (m.top < 0 || m.bottom > innerHeight || m.left < 0 || m.right > innerWidth) out.push('out of the window');
  const p = document.getElementById('session').getBoundingClientRect(), head = document.getElementById('head').getBoundingClientRect();
  if (m.left < p.left - 0.5 || m.right > p.right + 0.5) out.push('off the panel');
  if (head.height && head.left < m.right && m.left < head.right && head.bottom <= (btn?.top ?? 0) && m.top < head.bottom) out.push("over the thread's header");
  return out; })()`);
// Every picture taken with a menu open is looked at for both. A picture
// shows a toast only when it is the picture of that toast: a toast left
// by the step before goes first (it shows for 4 s), and the pointer rests
// on the sidebar's top edge, on no message and no button, unless the
// picture is of the pointer on something.
const cutSeen = [];
// headAt is how far under the open menu's top edge its first row starts
// (the model's picker's search field; else its first list's heading, the
// box with the space around the word; the first item of a menu with
// none, Where's and Chrome's), whatever the menu is scrolled to.
const headAt = () => js(`(() => { const m = document.querySelector('.sp-menu'), l = m.querySelector(':scope > .lfilter, .sp-ml, .sp-oi'); return Math.round(10 * (l.getBoundingClientRect().top - m.getBoundingClientRect().top + m.scrollTop)) / 10; })()`);
// heads is that for every menu the check looks at: each picture's, and
// each of the menus opened over a card. short: in a window up to 560 px
// tall, where a heading has less space around it (session.css).
const heads = [];
const OF_A_TOAST = ['session-options-running-W.png', 'session-options-chrome-not-available.png', 'session-options-chrome-checking.png', 'session-options-running-b.png'];
const OF_THE_POINTER = ['session-prestart-start-hover.png'];
const shoot = page.shot.bind(page);
const toastGone = () => until(() => js("![...document.querySelectorAll('.toast')].some((t) => t.getClientRects().length)"), 6000);
page.shot = async (name) => {
  if (!OF_A_TOAST.includes(name)) await toastGone();
  if (!OF_THE_POINTER.includes(name)) await page.mouse(2, 2);
  if ((await menu()).open) {
    cutSeen.push({ name, hint: await hintUnder(), lies: await lies() });
    heads.push({ what: name, at: await headAt(), short: (await js('innerHeight')) <= 560 });
  }
  return shoot(name);
};
// untilItemStill waits, on the page's clock, until a key on the
// keyboard's item would act (slk.keyStill), as a reader who reads the
// menu first.
const untilItemStill = () => until(() => js("(() => { const i = document.querySelector('.sp-menu .sp-oi.at'); return !!i && slk.keyStill(i, performance.now()); })()"));
// afterMenu waits, on the page's clock, until a key would act again
// after a menu's choice or close (session.js ignores the panel's keys for
// the press's 400 ms after one), as a reader who looks first.
// A key meant for just after a change carries its time (a timed press,
// lib.mjs): so long after (after) the menu's next opening (menuOpens) or
// the next choice in it (menuChooses: the menu closes, or the keyboard
// goes on to the effort list, which a choice of a model leaves open), on
// the page's clock (lib.mjs, whenTrue). A change that never came gives no
// time, and lib.mjs refuses to send the press.
const menuIsOpen = "(() => { const m = document.querySelector('.sp-menu'); return !!m && !m.hidden && m.getClientRects().length > 0; })()";
const menuOpens = () => page.whenTrue(menuIsOpen);
const menuChooses = () => page.whenTrue(`!${menuIsOpen} || document.querySelector('.sp-menu .sp-oi.at')?.dataset.option === 'effort'`);
const after = (t, ms) => (t == null ? NaN : t + ms);
const afterMenu = async () => { const t = await js('performance.now()'); await until(() => js(`performance.now() - ${t} > 420`)); };

if (look !== 't3') {
  check('the slk look draws no session panel, so no options row', !(await js("!!document.querySelector('#session')?.getClientRects().length")));
  done();
}

// ---------- The row says what the session runs with ----------
await page.asReader("slk.pinned.view('thread')");
await page.timedPresses();
await show('options');
await intoPanel();
let r = await row();
check('a running session: its chips show what it runs with, from the host and Claude Code (Sonnet 5.5 and its effort Low, Accept edits), each its value alone, where it runs and Chrome after their nouns',
  JSON.stringify(r) === JSON.stringify(['Sonnet 5.5 Low', 'Accept edits', 'Where In the folder', 'Chrome Off']), r);
let ch = await chips();
check('a chip draws no key cap: its aria-label says its noun and its value, its title its key; the model and the mode are in the box\'s foot row, where it runs and Chrome under the box',
  JSON.stringify(ch) === JSON.stringify([
    { label: 'Model: Sonnet 5.5, Low', title: 'Model and effort (m)', caps: 0, in: 'box' },
    { label: 'Mode: Accept edits', title: 'Mode (p)', caps: 0, in: 'box' },
    { label: 'Where: In the folder', title: 'Where is set at start', caps: 0, in: 'foot' },
    { label: 'Chrome: Off', title: 'Chrome is set at start', caps: 0, in: 'foot' },
  ]), ch);
// The path line says when the session started while it runs, and the
// folder alone once it stopped: the row over it is then the next one's.
const footOf = () => js("document.querySelector('#session .sp-foot .sp-in')?.textContent.trim()");
let age = { running: await footOf() };
let fixed = await setAt();
check('what a running session cannot change (Where, Chrome): plain words under the box, each after its noun with "set at start" in its title and not in the line, on one line with the folder in the 517 px panel',
  setOnce(fixed) && JSON.stringify(fixed.titles) === JSON.stringify(['Where is set at start', 'Chrome is set at start']) && fixed.says === '/work/project· started 25 min agoWhere In the folderChrome Off' && fixed.oneLine, fixed);
await page.shot('session-options-running.png');

await show('stopped');
r = await row();
check('a stopped session: the box\'s foot row says Next session and its chips show the thread\'s choice (Opus 5.6, High, Auto)',
  JSON.stringify(r) === JSON.stringify(['Next session', 'Opus 5.6 High', 'Auto', 'Where In the folder', 'Chrome On']), r);
await page.shot('session-options-stopped.png');
age.stopped = await footOf();
check('the path line says "started 25 min ago" while the session runs, and the folder alone under "Next session"', age.running === '/work/project· started 25 min ago' && age.stopped === '/work/project', age);
// Where, once it stopped: W opens its menu; a new worktree is chosen.
await intoPanel();
let from = s.posts.length;
await page.key('W');
let m = await menu();
check('W on a stopped session opens Where, with no heading over its list (its chip, right under it, says Where): In the folder (chosen) or In a new worktree', m.open && m.label === '' && JSON.stringify(m.items) === JSON.stringify(['folder*<', 'worktree'])
  && JSON.stringify(await js("[...document.querySelectorAll('.sp-menu .sp-oi')].map((i) => i.textContent)")) === JSON.stringify(['In the folder', 'In a new worktreeStarts from the default branch. Kept between sessions.']), m);
await page.shot('session-options-where-menu.png');
await untilItemStill();
await page.key('j');
await page.key('Enter');
await afterMenu();
await sleep(250);
let sent = posts(from);
check('j then Enter sends set-session-option where worktree: a name, never a path', sent.length === 1 && sent[0].option === 'where' && sent[0].value === 'worktree' && targetAnd(sent[0], 'option', 'value'), sent);

// A session that runs in a worktree: the row names it, fixed.
await show('worktree');
await intoPanel();
r = await row();
const foot = await js("document.querySelector('#session .sp-foot')?.textContent.trim()");
check('a session in a worktree: the words under the box say Where Worktree slack-<channel>-<ts>, and the foot names its folder',
  /^Where Worktree slack-[a-z0-9]+-[0-9]+$/.test(r[2] || '') && setOnce(await setAt()) && foot.includes('/.claude/worktrees/slack-'), { r, foot });
from = s.posts.length;
await page.key('W');
let plainly = await saysPlainly('Where is set at start.');
await sleep(150);
await page.shot('session-options-running-W.png');
check('W while it runs opens nothing, sends nothing and says "Where is set at start." in a plain toast, the row\'s own words', !(await menu()).open && !posts(from).length && plainly, { open: (await menu()).open, sent: posts(from), plainly, toast: await toasts() });
await page.shot('session-options-worktree.png');

await show('following');
await intoPanel();
r = await row();
check('the chips at rest: Opus 5.6 High, Auto, Where In the folder, Chrome Off', JSON.stringify(r) === JSON.stringify(['Opus 5.6 High', 'Auto', 'Where In the folder', 'Chrome Off']), r);
await page.shot('session-options-rest.png');
// The button and its menu agree: the model and the effort the button
// names are the ones its menu marks chosen, in every fixture of a
// session that runs.
const agree = {};
for (const st of ['following', 'options', 'working', 'asks', 'reconnecting', 'worktree', 'named', 'fast-running', 'bypass-running']) {
  await show(st);
  agree[st] = await js(`(() => { const b = document.querySelector('#session .sp-opt[data-option="model"]'), chosen = (o) => document.querySelector('#session .sp-optmenu[data-option="' + o + '"] .sp-oi[aria-checked="true"] .sp-oil')?.textContent ?? null;
    return { model: b.querySelector('b').textContent, effort: b.querySelector('.sp-also[data-option="effort"]')?.textContent ?? null, marks: [chosen('model'), chosen('effort')] }; })()`);
}
check('in each fixture of a running session the Model button names the model and the effort its menu marks chosen, and no "fake" name', Object.values(agree).every((x) => x.model === x.marks[0] && x.effort === x.marks[1] && !/fake/.test(x.model)), agree);
await show('following');
await intoPanel();

// ---------- m opens the model menu; Enter as it opens chooses nothing ----------
from = s.posts.length;
const modelMenu = menuOpens();
await page.key('m');
m = await menu();
// The levels as the menu sends them: the one the row's model runs at with
// none named (level: Opus 5.6's is medium) sends "default", for a session
// that runs too.
const EFFORTS = (at, level = 'medium') => ['low', 'medium', 'high', 'xhigh', 'max'].map((n) => 'effort:' + (n === level ? 'default' : n) + (at[n] || ''));
check('m in the panel opens the model menu as the top layer, with the cursor, the keyboard on the thread\'s choice (opus); the effort is its second list (high chosen)',
  m.open && m.top === 'session-option' && m.cursor && m.label === 'Model' && JSON.stringify(m.items) === JSON.stringify(['opus*<', 'sonnet', 'haiku', 'default', ...EFFORTS({ high: '*' })]), m);
const names = () => js("[...document.querySelectorAll('.sp-menu .sp-oi[data-option=\"model\"] .sp-oil')].map((i) => i.textContent)");
// cols is the menu's lists as they lie: each one's label, and whether
// they are side by side (or one under the other).
const cols = () => js(`(() => { const c = [...document.querySelectorAll('.sp-menu .sp-mc')].map((e) => ({ label: e.querySelector('.sp-ml').textContent, r: e.getBoundingClientRect() }));
  return { labels: c.map((x) => x.label), beside: c.length === 3 && c[1].r.left >= c[0].r.right - 1 && Math.abs(c[1].r.top - c[0].r.top) < 1, under: c.length === 3 && c[1].r.top >= c[0].r.bottom - 1,
    foot: c.length === 3 && c[2].r.top >= Math.max(c[0].r.bottom, c[1].r.bottom) - 1 && Math.abs(c[2].r.left - c[0].r.left) < 1 && Math.abs(c[2].r.right - c[1].r.right) < 1 }; })()`);
let lay2 = await cols();
check('the model picker is two lists side by side, Model then Effort, and the speed in a foot row under both, as T3 Code\'s model picker', JSON.stringify(lay2.labels) === JSON.stringify(['Model', 'Effort', 'Speed']) && lay2.beside && lay2.foot, lay2);
let named = await names();
check('the model menu names the model each alias means, as Claude Code listed them, one row per model: Default is no row of its own',
  JSON.stringify(named) === JSON.stringify(['Opus 5.6', 'Sonnet 5.5', 'Haiku 5.5', 'Fable 5.2']), named);
await page.key('Enter', { unseen: true, at: after(await modelMenu, 100) });
await sleep(150);
check('Enter as the menu opens chooses nothing and says why', !posts(from).length && (await toasts()).includes('The menu just opened') && (await menu()).open, { sent: posts(from), toasts: await toasts() });
await page.shot('session-options-model-menu.png');
await untilItemStill();
await page.key('j');
await page.key('Enter');
await afterMenu();
await sleep(250);
sent = posts(from);
m = await menu();
check('j then Enter, once the menu held still, sends set-session-option: the Target, the option and the name, nothing else; the menu stays open, the keyboard on the effort',
  sent.length === 1 && sent[0].type === 'set-session-option' && sent[0].option === 'model' && sent[0].value === 'sonnet' && targetAnd(sent[0], 'option', 'value')
  && m.open && JSON.stringify(m.items.slice(4)) === JSON.stringify(EFFORTS({ high: '*<' })), { sent, m });
// slk draws the row with the model the reader chose: the keyboard's
// item (the effort) is as it was, so nothing holds the keys.
const chosen = (html, option, from_, to) => html.replace(`data-option="${option}" data-value="${from_}" aria-checked="true"`, `data-option="${option}" data-value="${from_}" aria-checked="false"`)
  .replace(`data-option="${option}" data-value="${to}" aria-checked="false"`, `data-option="${option}" data-value="${to}" aria-checked="true"`);
state.session = chosen(fx('stopped', 'session'), 'model', 'opus', 'sonnet');
s.push('session');
await until(() => js("!!document.querySelector('.sp-menu .sp-oi[data-option=\"model\"][data-value=\"sonnet\"][aria-checked=\"true\"]')"));
await sleep(150);
m = await menu();
check('slk drawing the model he chose as chosen holds no key: the menu stays, the keyboard on the effort', m.open && !(await js('!!slk.holding()')) && m.items[0] === 'opus' && m.items[1] === 'sonnet*' && m.items[6] === 'effort:high*<', m);
await page.shot('session-options-model-chosen.png');
from = s.posts.length;
await page.key('k');
await page.key('k');
await page.key('k');
m = await menu();
check('k moves in the effort list only, round its ends (high, medium, low, max)', JSON.stringify(m.items) === JSON.stringify(['opus', 'sonnet*', 'haiku', 'default', ...EFFORTS({ high: '*', max: '<' })]), m);
await untilItemStill();
await page.key('Enter');
await afterMenu();
await sleep(250);
sent = posts(from);
check('Enter on an effort sends set-session-option effort and closes the menu', sent.length === 1 && sent[0].option === 'effort' && sent[0].value === 'max' && targetAnd(sent[0], 'option', 'value') && !(await menu()).open, sent);
state.session = null;
s.push('session');
await sleep(250);

// ---------- ← and →, e, and Esc ----------
await page.key('m');
await page.key('ArrowRight');
m = await menu();
const right = m.items.indexOf('effort:high*<') === 6 && m.items[0] === 'opus*';
await page.key('ArrowRight');
await page.key('h');
m = await menu();
const left = m.items[0] === 'opus*<' && m.items[6] === 'effort:high*';
await page.key('l');
await untilItemStill();
from = s.posts.length;
await page.key('Enter');
await afterMenu();
check('→ (or l) takes the keyboard to the effort\'s choice and ← (or h) back to the model\'s, a → past the last list stays; Enter on the choice the thread has sends nothing and closes',
  right && left && !posts(from).length && !(await menu()).open, { right, left, m, sent: posts(from) });
await page.key('m');
await untilItemStill();
from = s.posts.length;
await page.key('Enter');
m = await menu();
check('Enter on the model the thread has sends nothing and goes on to the effort', !posts(from).length && m.open && m.items[6] === 'effort:high*<', { m, sent: posts(from) });
await page.key('Escape');
await afterMenu();
await page.key('m');
await page.key('ArrowRight');
await page.shot('session-options-effort-menu.png');
// The keyboard is on the effort; the model's row is only chosen.
const rows2 = await js(`(() => { const at = document.querySelector('.sp-menu .sp-oi.at'), chosen = [...document.querySelectorAll('.sp-menu .sp-oi[aria-checked="true"]')].find((i) => !i.classList.contains('at')), plain = document.querySelector('.sp-menu .sp-oi:not(.at):not([aria-checked="true"])');
  const g = (e) => ({ ground: getComputedStyle(e).backgroundColor, bar: getComputedStyle(e).backgroundImage !== 'none', edge: getComputedStyle(e).boxShadow }); return { at: g(at), chosen: g(chosen), plain: g(plain) }; })()`);
check('the keyboard\'s row is drawn as the page draws every row the keys are on, the selection\'s fill and the mark\'s bar, with no ring of its own; the row that is only chosen has neither, as any other row',
  rows2.at.edge === 'none' && rows2.at.bar && rows2.at.ground !== rows2.chosen.ground && rows2.chosen.edge === 'none' && !rows2.chosen.bar && rows2.chosen.ground === rows2.plain.ground, rows2);
await page.key('Escape');
await afterMenu();
check('Esc closes it, and the keys stay in the panel', !(await menu()).open && (await js('slk.session.active()')), await menu());
// e and w are the sidebar's (settle, snooze): in the panel they open no
// menu and do nothing, to the session or to the thread.
from = s.posts.length;
await page.key('e');
await page.key('w');
await sleep(250);
check('e and w in the panel open no menu and send nothing: the effort is in m, where is W, and the thread is neither settled nor snoozed',
  !(await menu()).open && !s.posts.slice(from).length && (await js('slk.session.active()')) && !(await js('slk.top()?.name || ""')), s.posts.slice(from));

// ---------- p and a click ----------
from = s.posts.length;
await page.key('p');
m = await menu();
check('p on a running session opens the permission mode menu: default, acceptEdits, plan, auto, and no bypassPermissions, which is set only when a session starts', m.open && m.label === 'Mode' && JSON.stringify(m.items) === JSON.stringify(['default', 'acceptEdits', 'plan', 'auto*<']), m);
await page.shot('session-options-mode-menu.png');
const words = await js("[...document.querySelectorAll('.sp-menu .sp-oi .sp-oil')].map((i) => i.textContent)");
check('the mode menu names each mode in words', JSON.stringify(words) === JSON.stringify(['Ask first', 'Accept edits', 'Plan', 'Auto']), words);
// marks is the open menu's rows: what each says under its name, whether
// it has a shape before its name, and the mark at its end (a check on
// the thread's choice, drawn by the page: no word says "chosen").
const marks = () => js(`[...document.querySelectorAll('.sp-menu .sp-oi')].map((i) => ({ value: i.dataset.value, says: i.querySelector('.sp-oin')?.textContent || '', shape: !!i.querySelector('.sp-ois svg')?.getClientRects().length,
  mark: getComputedStyle(i, '::after').content.replace(/"/g, ''), slot: parseFloat(getComputedStyle(i, '::after').width), text: i.textContent }))`);
let mk0 = await marks();
check('each mode has its shape before its name and what it does under it; the thread\'s choice (Auto) has a check at its row\'s end, in a place every row keeps, and no row says "chosen"',
  JSON.stringify(mk0.map((x) => x.says)) === JSON.stringify(['Asks before each edit and command.', 'Edits files without asking. Asks before commands.', 'Reads and plans. Changes nothing.', "Claude Code's own check decides what to ask about."])
  && mk0.every((x) => x.shape && x.slot === 14 && !/chosen/i.test(x.text)) && JSON.stringify(mk0.map((x) => x.mark)) === JSON.stringify(['', '', '', '✓']), mk0);
await page.key('l');
const oneList = !(await menu()).open;
await afterMenu();
await page.key('p');
await untilItemStill();
check('in a menu of one list l is any other key: it closes the menu', oneList && (await menu()).open && (await cols()).labels.length === 0, await menu());
await page.click('.sp-menu .sp-oi[data-value="acceptEdits"]');
await afterMenu();
await sleep(250);
sent = posts(from);
check('a click on Accept edits sends set-session-option mode acceptEdits', sent.length === 1 && sent[0].option === 'mode' && sent[0].value === 'acceptEdits' && targetAnd(sent[0], 'option', 'value'), sent);

// ---------- An item slk drew again changed is new: a key on it waits ----------
from = s.posts.length;
await page.key('p');
await untilItemStill();
const kept = await js("(() => { window.__it = document.querySelector('.sp-menu .sp-oi.at'); return !!window.__it; })()");
s.push('session');
await sleep(250);
const same = await js("window.__it.isConnected && window.__it === document.querySelector('.sp-menu .sp-oi.at')");
const moved = fx('following', 'session').replace('data-option="mode" data-value="auto" aria-checked="true"', 'data-option="mode" data-value="auto" aria-checked="false"')
  .replace('data-option="mode" data-value="plan" aria-checked="false"', 'data-option="mode" data-value="plan" aria-checked="true"');
const shown = js("new Promise((ok) => { const t0 = performance.now(); const tick = () => { if (document.querySelector('.sp-menu .sp-oi[data-value=\"plan\"][aria-checked=\"true\"]')) return ok(true); if (performance.now() - t0 > 3000) return ok(false); requestAnimationFrame(tick); }; tick(); })");
state.session = moved;
s.push('session');
const redrawn = await shown;
await page.key('Enter', { unseen: true });
await sleep(150);
const notice = await js("document.body.innerText.match(/Keys held|slk moved|on its own|Go on/g) || []");
check('slk drawing the same part again keeps the menu\'s items; drawing it with the choice moved makes the keyboard\'s item new, the page says nothing of slk moving, and an Enter that comes before he could have seen the new item chooses nothing',
  kept && same && redrawn && !notice.length && !posts(from).length, { kept, same, redrawn, notice, sent: posts(from) });
await page.key('Escape');
await afterMenu();
state.session = null;
s.push('session');
await sleep(250);

// ---------- Keys typed in the box open nothing ----------
from = s.posts.length;
await page.key('i');
await page.type('mpWb');
const typed = await js("document.getElementById('session-box').value");
check('m, p, W and b typed in the box are text: no menu opens, nothing is sent', typed === 'mpWb' && !(await menu()).open && !posts(from).length, { typed, sent: posts(from) });
await page.asReader("(document.getElementById('session-box').value = '', true)");
await page.key('Escape');
await afterMenu();

// ---------- A mode change while an ask waits answers nothing ----------
await show('asks');
await intoPanel();
from = s.posts.length;
await page.key('p');
await page.key('y');
await sleep(150);
check('y with the mode menu open closes it and allows nothing', !(await menu()).open && !posts(from).length, posts(from));
await afterMenu();
await page.key('p');
await untilItemStill();
await page.key('k');
await page.key('Enter');
await afterMenu();
await sleep(250);
sent = posts(from);
const card = await js("!!document.querySelector('#session .sp-ask')");
check('a mode chosen while an ask waits sends set-session-option only (plan), and the ask stays', sent.length === 1 && sent[0].type === 'set-session-option' && sent[0].value === 'plan' && card, { sent, card });

// ---------- A name the page does not offer is never sent ----------
const forged = fx('following', 'session')
  .replace('data-option="mode" data-value="plan"', 'data-option="mode" data-value="dontAsk"')
  .replace('data-option="model" data-value="sonnet"', 'data-option="model" data-value="opus --permission-mode bypassPermissions"');
await show('following', forged);
await intoPanel();
from = s.posts.length;
await page.key('p');
await untilItemStill();
await page.key('k');
await untilItemStill();
const at = await js("document.querySelector('.sp-menu .sp-oi.at')?.dataset.value");
await page.key('Enter');
await page.key('Escape');
await afterMenu();
await page.key('m');
await untilItemStill();
await page.key('j');
await untilItemStill();
const at2 = await js("document.querySelector('.sp-menu .sp-oi.at')?.dataset.value");
await page.key('Enter');
await sleep(250);
check('a part that draws a mode the page does not offer (dontAsk), or a model with a flag in it, gets nothing sent: the page sends only the names it offers',
  at === 'dontAsk' && at2 === 'opus --permission-mode bypassPermissions' && !posts(from).length, { at, at2, sent: posts(from) });
await page.key('Escape');
await afterMenu();

// ---------- Before a thread's first session ----------
// s (or Follow) on a pinned thread with no session shows the panel: it
// says none runs, asks slk for the thread's options, then shows them in
// the row with Start. s again on a Start that held still starts with
// what the row shows; a fast second s, Enter, and a double Enter in a
// menu start nothing; hiding the panel starts nothing.
const toThread = () => page.asReader('(slk.session.leave(), slk.pinnedList.leave(), slk.list.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)');
const startBtn = "document.querySelector('#session [data-action=\"start-session\"]')";
const untilStartStill = () => until(() => js(`(() => { const b = ${startBtn}; return !!b && b.getClientRects().length > 0 && slk.keyStill(b, performance.now()); })()`));
const panelShows = () => js("!!document.getElementById('session').getClientRects().length");
// fresh draws the thread with no session again, its options not read,
// the panel hidden and the keys in the thread.
const fresh = async () => {
  if (await panelShows()) {
    await page.asReader(`(slk.session.toggle(${JSON.stringify(OPEN)}), true)`);
  }
  await show('reading');
  await until(async () => !(await panelShows()));
  await toThread();
};
for (const w of [1440]) await page.size(w, 900);
await fresh();
let pre = { shows: await panelShows(), sent: posts(s.posts.length) };
check('a pinned thread with no session: no panel until he asks, and nothing is sent', !pre.shows, pre);
from = s.posts.length;
await page.key('s');
await until(() => js(`!!${startBtn}`));
pre = await js(`(() => { const p = document.getElementById('session'); const t = (sel) => p.querySelector(sel)?.textContent.replace(/\\s+/g, ' ').trim() || ''; return { head: t('.sp-head'), talk: t('.sp-scroll'), card: t('.sp-cardslot'), keys: slk.session.active(), box: document.getElementById('session-box').disabled }; })()`);
r = await row();
sent = posts(from);
check('s on it shows the panel with the keys in it: "No session yet", an empty transcript, the card that says "No session yet." and no more, the row of the thread\'s options and Start; it asks slk for the options (the Target only) and starts nothing',
  pre.head.includes('No session yet') && pre.talk === '' && pre.card.replace(/\s+/g, '') === 'Nosessionyet.Starts' && pre.keys && pre.box
  && JSON.stringify(r) === JSON.stringify(['Next session', 'Opus 5.6 High', 'Auto', 'Where In the folder', 'Chrome On'])
  && sent.length === 1 && sent[0].type === 'read-session-options' && targetAnd(sent[0]), { pre, r, sent });
const preCard = await js(`(() => { const c = document.querySelector('#session .sp-stopped'), w = c.querySelector('.sp-why').getBoundingClientRect(), b = c.querySelector('.sp-btn').getBoundingClientRect(), r = c.getBoundingClientRect(), mid = (x) => (x.top + x.bottom) / 2;
  return { level: Math.abs(mid(w) - mid(b)) <= 2, left: w.right <= b.left, pad: [Math.round(Math.min(w.top, b.top) - r.top), Math.round(r.bottom - Math.max(w.bottom, b.bottom))] }; })()`);
check('1440x900: the card before a start is one row, "No session yet." at the left of Start and level with it, with the same space above the row as under it', preCard.level && preCard.left && Math.abs(preCard.pad[0] - preCard.pad[1]) <= 1, preCard);
await page.shot('session-prestart-1440.png');

await fresh();
from = s.posts.length;
const panelCame = page.whenTrue("document.getElementById('session').getClientRects().length > 0");
await page.key('s');
await page.key('s', { unseen: true, at: after(await panelCame, 20) });
await sleep(300);
const early = posts(from).filter((p) => p.type === 'start-session');
const said = await toasts();
await untilStartStill();
await page.key('s');
await sleep(250);
sent = posts(from).filter((p) => p.type === 'start-session');
check('s s pressed fast starts nothing and says why; s on the Start once it held still starts one session, naming the row it showed',
  !early.length && /still reading this thread|The panel just opened/.test(said) && sent.length === 1 && targetAnd(sent[0], 'shown') && sent[0].shown === 'opus/high/auto/folder/on', { early, said, sent });

// slk draws the row again changed (another slk chose fable): s just
// then starts nothing; s once the new row held still starts it.
await fresh();
await page.key('s');
await untilStartStill();
from = s.posts.length;
const changed = fx('prestart', 'session').replace('data-choice="opus/high/auto/folder/on"', 'data-choice="fable/high/auto/folder/on"')
  .replace('aria-label="Model: Opus 5.6, High"', 'aria-label="Model: Fable, High"').replace('<b>Opus 5.6</b>', '<b>Fable</b>');
if (changed === fx('prestart', 'session') || !changed.includes('<b>Fable</b>')) throw new Error('the prestart fixture no longer reads as this check changes it');
const rowChanged = page.whenTrue("(document.querySelector('#session .sp-opt[data-option=\"model\"] b')?.textContent || '') === 'Fable'");
state.session = changed;
s.push('session');
const rowAt = await rowChanged;
const rowRedrawn = rowAt != null;
await page.key('s', { unseen: true, at: rowAt });
await sleep(200);
const rowEarly = posts(from).filter((p) => p.type === 'start-session');
await until(() => js("[...document.querySelectorAll('#session .sp-opt')].every((o) => slk.keyStill(o, performance.now()))"));
await page.key('s');
await sleep(250);
sent = posts(from).filter((p) => p.type === 'start-session');
check('the row drawn again changed: s just then starts nothing and says so in the sentence slk refuses such a start with; s once it held still starts with the new row',
  rowRedrawn && !rowEarly.length && (await toastSaid()) === START_CHANGED && sent.length === 1 && sent[0].shown === 'fable/high/auto/folder/on', { rowRedrawn, rowEarly, sent });
state.session = null;

await fresh();
await page.key('s');
await untilStartStill();
from = s.posts.length;
await page.key('Enter');
await sleep(250);
check('Enter in the panel before a session starts nothing', !posts(from).some((p) => p.type === 'start-session'), posts(from));
await page.click('#session [data-action="start-session"]');
await sleep(250);
sent = posts(from).filter((p) => p.type === 'start-session');
check('a click on Start, once it held still, starts one session', sent.length === 1 && targetAnd(sent[0], 'shown'), sent);

await fresh();
await page.key('s');
await untilStartStill();
// The pointer on Start: the button looks as it does at rest, as the
// page's other main buttons do. It was dimmed to 92%, which the contrast
// measure read as 4.19:1 in the dark theme. The toast of the step
// before goes first, and the pointer goes to Start only then, from the
// window's corner; the row is asked after the picture, of what it
// shows. Some runs' pictures showed the thread's message at half the
// pointer's place as the one under it, with its buttons. What made the
// checks' Chrome do so is not known: three replays of these steps, with
// a toast going under a resting pointer too, did not bring it back.
await toastGone();
const onStart = await js(`(() => { const r = ${startBtn}.getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()`);
await page.mouse(2, 2);
await page.mouse(onStart[0], onStart[1]);
await page.shot('session-prestart-start-hover.png');
const hovered = await js(`(() => { const b = ${startBtn}; return { hover: b.matches(':hover'), opacity: getComputedStyle(b).opacity, message: !!document.querySelector('.msg:hover'), bars: [...document.querySelectorAll('.msg > .acts')].filter((a) => a.getClientRects().length).length }; })()`);
check('with the pointer on Start the button is not dimmed, and no message of the thread is under the pointer or shows its buttons', hovered.hover && hovered.opacity === '1' && !hovered.message && hovered.bars === 0, hovered);
from = s.posts.length;
await page.key('W');
await page.shot('session-prestart-where-menu.png');
await untilItemStill();
await page.key('j');
const whereChosen = menuChooses();
await page.key('Enter');
const chosenAt = await whereChosen;
await page.key('Enter', { unseen: true, at: after(chosenAt, 20) });
await page.key('s', { unseen: true, at: after(chosenAt, 40) });
await sleep(300);
sent = posts(from);
check('before a start, W chooses where it runs; a second Enter or an s typed right after the choice starts nothing',
  sent.length === 1 && sent[0].type === 'set-session-option' && sent[0].option === 'where' && sent[0].value === 'worktree', sent);
await page.click('#session .sp-head [data-action="panel"]');
await sleep(250);
check('hiding the panel before a start starts nothing', !(await panelShows()) && !posts(from).some((p) => p.type === 'start-session'), posts(from));

state.refuseRead = 'Set [claude_code] in config.toml to follow threads.';
await fresh();
await page.key('s');
const refusedRead = await until(() => js("[...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('Set [claude_code] in config.toml'))"));
state.refuseRead = '';
check('slk refusing to read the options says its reason in a toast, and nothing starts', refusedRead && !posts(from).some((p) => p.type === 'start-session'), await toasts());

// ---------- Bypass permissions ----------
// The mode's menu offers it last while no session runs, in words, with
// the warning triangle and what it means under it. The triangle is on
// the Mode button too while that is the row's mode. The panel says what
// it means once, where the reader acts: in the card beside Start; beside
// the mode while the session runs (in words: the button has the
// triangle); on a stopped session's card in a line of its own above the
// buttons, ending over Continue. A stopped session that ran in it shows
// the thread's own mode in the row, which a new session starts with, and
// its card's line says Continue resumes it in Bypass permissions. A
// start names the row it showed; a continue names what the card said.
// The bypass-* parts are the steps an App played (internal/ui's
// playBypassSteps).
const WARNS = 'Claude Code acts without asking.';
const CONTINUES = 'Continue resumes it in Bypass permissions: Claude Code acts without asking.';
// warning is the panel's warning as the reader sees it, null with none:
// its words, its shape, its colour (the panel's amber), that it is the
// only one and inside the panel, and where it is: in the card with Start
// (card; beside: left of the button or on the line above it), in a
// stopped session's card (line; above: over the buttons, its words at
// the left edge of the card's first line's words and its triangle under
// that line's shape, each sentence on one line), or in the box's foot row
// (row; left: left of the row's controls, or on a line over them). seen says it is on screen, in the
// window with nothing over it; press says the same of the card's Start
// or Continue, null with none. triangles counts the warning triangles in
// the panel, the Mode button's included.
const warning = () => js(`(() => { const all = [...document.querySelectorAll('#session .sp-warn')].filter((w) => w.getClientRects().length); if (!all.length) return null;
  const w = all[0], r = w.getBoundingClientRect(), p = document.getElementById('session').getBoundingClientRect();
  const on = (el) => { const q = el.getBoundingClientRect(), at = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return !!at && el.contains(at) && q.top >= 0 && q.bottom <= innerHeight; };
  const ctls = document.querySelector('#session .sp-ctls').getBoundingClientRect();
  const btn = document.querySelector('#session .sp-cardslot .sp-main'), first = w.parentElement.querySelector('.sp-btn')?.getBoundingClientRect();
  const btns = [...w.parentElement.querySelectorAll('.sp-acts .sp-btn')].map((b) => b.getBoundingClientRect());
  const why = w.parentElement.querySelector('.sp-why'), L = (e) => e?.getBoundingClientRect().left ?? NaN;
  const sentences = [...w.querySelectorAll(':scope > span > span')];
  const probe = document.createElement('span'); probe.style.color = 'var(--pn-amber)'; document.getElementById('session').append(probe); const amber = getComputedStyle(probe).color; probe.remove();
  return { count: all.length, text: w.textContent.trim(), shape: !!w.querySelector('svg')?.getClientRects().length, amber: getComputedStyle(w).color === amber,
    where: w.classList.contains('sp-warnline') ? 'line' : w.closest('.sp-cardslot') ? 'card' : w.closest('.sp-says') ? 'row' : '',
    beside: !!btn && !!first && w.nextElementSibling === btn.parentElement && (r.right <= first.left + 0.5 || r.bottom <= first.top + 0.5),
    above: btns.length > 0 && btns.every((b) => r.bottom <= b.top + 0.5) && Math.abs(L(w.querySelector(':scope > span')) - L(why?.querySelector('span'))) < 1 && Math.abs(L(w.querySelector('svg')) - L(why?.querySelector('svg'))) < 1,
    whole: sentences.length > 0 && sentences.every((x) => x.getClientRects().length === 1), sentences: sentences.map((x) => x.textContent),
    left: r.right <= ctls.left + 0.5 || r.bottom <= ctls.top + 0.5,
    inside: r.left >= p.left && r.right <= p.right + 0.5, lines: Math.round(r.height / 18), seen: on(w), press: btn ? on(btn) : null,
    triangles: [...document.querySelectorAll('#session .sp-warn svg, #session .sp-mark svg')].filter((t) => t.getClientRects().length).length }; })()`);
const warned = (w, where, text = WARNS) => !!w && w.count === 1 && w.text === text && w.amber && w.inside && w.seen && w.where === where
  && (where === 'card' ? w.shape && w.beside && w.press && w.lines === 1 : where === 'line' ? w.shape && w.above && w.whole && w.press : w.shape && w.left && w.lines === 1 && w.triangles === 2);
// mark is the warning triangle on the Mode button, null with none: amber,
// drawn, before the value.
const mark = () => js(`(() => { const m = [...document.querySelectorAll('#session .sp-opt[data-option="mode"] .sp-mark')].find((e) => e.getClientRects().length); if (!m) return null;
  const probe = document.createElement('span'); probe.style.color = 'var(--pn-amber)'; document.getElementById('session').append(probe); const amber = getComputedStyle(probe).color; probe.remove();
  return { amber: getComputedStyle(m).color === amber, shape: (m.querySelector('svg')?.getBoundingClientRect().width || 0) > 0, before: m.getBoundingClientRect().right <= m.parentElement.querySelector('b').getBoundingClientRect().left + 0.5 }; })()`);
const marked = (k) => !!k && k.amber && k.shape && k.before;
// before shows the panel of the thread before a session, drawn as part
// name once slk has read its options.
const before = async (name) => {
  state.then = name;
  await fresh();
  await page.key('s');
  await until(() => js(`!!${startBtn}`));
  state.then = 'prestart';
};
const contBtn = "document.querySelector('#session [data-action=\"continue-session\"]')";
// edges is the one left edge in the box and under it: where the box's
// text starts (text), each thing the box's foot row says at its left
// ("Next session", the row's line, the warning), and the foot's folder.
const edges = () => js(`(() => { const L = (e) => Math.round(e.getBoundingClientRect().left * 10) / 10;
  const f = document.getElementById('session-box'), fs = getComputedStyle(f);
  return { text: Math.round((f.getBoundingClientRect().left + parseFloat(fs.borderLeftWidth) + parseFloat(fs.paddingLeft)) * 10) / 10,
    lines: [...document.querySelectorAll('#session .sp-says > *')].filter((e) => e.getClientRects().length).map((e) => [e.className, L(e)]), foot: L(document.querySelector('#session .sp-foot svg')) }; })()`);
const oneEdge = (e) => e.lines.every(([, x]) => Math.abs(x - e.text) <= 1) && Math.abs(e.foot - e.text) <= 1;
// inView says what of the panel is whole on screen above the key line:
// the box, every chip and every word of its foot row and of the foot, the
// foot, the card's buttons, the warning; null for what the panel does
// not have.
const inView = () => js(`(() => { const kl = document.getElementById('keyline').getBoundingClientRect().top; const ok = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= kl + 0.5; };
  const q = (sel) => document.querySelector('#session ' + sel);
  return { box: ok(document.getElementById('session-box')), row: [...document.querySelectorAll('#session .sp-says > *, #session .sp-does, #session .sp-opt')].filter((e) => e.getClientRects().length).every(ok), foot: ok(q('.sp-foot')),
    press: ok(q('.sp-cardslot .sp-acts')), warn: ok(q('.sp-warn')), says: ok(q('.sp-cardslot .sp-why')), ask: ok(q('.sp-ask')),
    talk: (() => { const t = q('.sp-scroll'); return getComputedStyle(t).visibility === 'hidden' ? 'not shown' : Math.round(t.clientHeight); })(),
    // A card in a window too short for it (null: the card is whole) is
    // one row: its first line's words (why) left of its buttons and level
    // with them (beside), cut with an ellipsis where they do not fit
    // (cut), claude's stderr not shown; and it is as far from the card's
    // top edge as from its bottom one (pad: [above, below], px).
    short: (() => { const c = q('.sp-stopped.sp-short') || q('.sp-stopped.sp-prestart'); if (!c) return null; const cr = c.getBoundingClientRect(), s = getComputedStyle(c);
      const shown = [...c.querySelectorAll('.sp-why, .sp-cnote, .sp-warn, .sp-btn')].filter((x) => x.getClientRects().length).map((x) => x.getBoundingClientRect());
      const why = c.querySelector('.sp-why'), words = why.querySelector('span'), wr = why.getBoundingClientRect(), b = c.querySelector('.sp-btn').getBoundingClientRect(), mid = (r) => (r.top + r.bottom) / 2;
      return { why: words.textContent, beside: wr.right <= b.left + 0.5 && Math.abs(mid(wr) - mid(b)) <= 2 && Math.abs(wr.left - cr.left - parseFloat(s.borderLeftWidth) - parseFloat(s.paddingLeft)) < 1, cut: words.scrollWidth > words.clientWidth,
        stderr: !!c.querySelector('.sp-stderr')?.getClientRects().length, pad: [Math.round(Math.min(...shown.map((r) => r.top)) - cr.top), Math.round(cr.bottom - Math.max(...shown.map((r) => r.bottom)))] }; })() }; })()`);
// A stopped session's short card stands for its box too (box false): the
// box would say "The session stopped" under a card that says why.
const allInView = (v, box = true) => v.box === box && v.row && v.foot && v.press !== false && v.warn !== false && v.ask !== false && v.says !== false;
// cardOrder is the parts of a stopped session's card as the reader meets
// them, down and then across.
const cardOrder = () => js(`(() => { const c = document.querySelector('#session .sp-stopped'), mid = (r) => (r.top + r.bottom) / 2;
  const parts = [['warning', c.querySelector('.sp-warn')], ['why', c.querySelector('.sp-why')], ['buttons', c.querySelector('.sp-acts')]].filter(([, e]) => e?.getClientRects().length).map(([n, e]) => [n, e.getBoundingClientRect()]);
  return parts.sort(([, a], [, b]) => (Math.abs(mid(a) - mid(b)) < 8 ? a.left - b.left : a.top - b.top)).map(([n]) => n).join(', '); })()`);
const storedOrder = {};
// oneRow says a short card keeps its first line beside its buttons, with
// these words, and even padding above and below.
const oneRow = (v, why) => !!v.short && v.short.why === why && v.short.beside && !v.short.stderr && Math.abs(v.short.pad[0] - v.short.pad[1]) <= 1;

for (const st of ['following', 'options', 'asks', 'stopped']) {
  await show(st);
  const none = { warning: await warning(), mark: await mark() };
  check(`${st}: a row whose mode is not Bypass permissions shows no warning and no triangle`, none.warning === null && none.mark === null, none);
}
await intoPanel();
from = s.posts.length;
await page.key('p');
m = await menu();
const modeWords = await js("[...document.querySelectorAll('.sp-menu .sp-oi')].map((i) => [...i.children].map((c) => c.textContent).join(' / '))");
check('p with no session running opens the mode menu with Bypass permissions last, in words, with what it means under it',
  m.open && JSON.stringify(m.items) === JSON.stringify(['default', 'acceptEdits', 'plan', 'auto*<', 'bypassPermissions'])
  && JSON.stringify(modeWords.map((x) => x.split(' / ')[0])) === JSON.stringify(['Ask first', 'Accept edits', 'Plan', 'Auto', 'Bypass permissions']) && modeWords[4] === `Bypass permissions / ${WARNS}`, { m, modeWords });
// slots is the shape's slot of each row of the open menu's list for
// option: where it ends (the name starts there), and which rows have a
// shape in it, in the panel's amber or not.
const slots = (option) => js(`(() => { const probe = document.createElement('span'); probe.style.color = 'var(--pn-amber)'; document.body.append(probe); const amber = getComputedStyle(probe).color; probe.remove();
  return [...document.querySelectorAll('.sp-menu [data-option="${option}"] .sp-ois')].map((e) => ({ ends: Math.round(e.getBoundingClientRect().right * 10) / 10, shape: !!e.querySelector('svg')?.getClientRects().length, amber: getComputedStyle(e).color === amber })); })()`);
let sl = await slots('mode');
check('its row has the warning triangle, amber, where the other modes have their shapes, none of them amber: the five names start at one left edge',
  sl.length === 5 && new Set(sl.map((x) => x.ends)).size === 1 && sl.every((x) => x.shape) && sl.slice(0, 4).every((x) => !x.amber) && sl[4].amber, sl);
await untilItemStill();
await page.key('j');
await page.key('Enter');
await afterMenu();
await sleep(250);
sent = posts(from);
check('j then Enter on it sends set-session-option mode bypassPermissions', sent.length === 1 && sent[0].type === 'set-session-option' && sent[0].option === 'mode' && sent[0].value === 'bypassPermissions' && targetAnd(sent[0], 'option', 'value'), sent);

await before('prestart');
let warn = await warning();
check('before a session, with another mode chosen: no warning', warn === null, warn);
await before('bypass-picked');
r = await row();
warn = await warning();
let mk = await mark();
check('Bypass permissions chosen before Start: the row says so with the amber triangle before the value, and its warning shows in the card beside Start, amber with the warning triangle and the words',
  r.includes('Bypass permissions') && marked(mk) && warned(warn, 'card'), { r, mk, warn });
await untilStartStill();
from = s.posts.length;
await page.key('s');
await sleep(250);
sent = posts(from).filter((p) => p.type === 'start-session');
check('s then starts one session, and the row it names holds bypassPermissions', sent.length === 1 && targetAnd(sent[0], 'shown') && sent[0].shown === 'fable/high/bypassPermissions/folder/on/fast', sent);

await show('bypass-running');
await intoPanel();
r = await row();
warn = await warning();
mk = await mark();
fixed = await setAt();
check('a session running with it: the mode\'s chip says Bypass permissions with the triangle, the warning is at the left of the box\'s foot row with its triangle before its words, and Chrome On as before it started',
  r.includes('Bypass permissions') && marked(mk) && warned(warn, 'row') && r.includes('Chrome On') && setOnce(fixed), { r, mk, warn, fixed });
await page.key('p');
m = await menu();
check('its mode menu lists Bypass permissions as chosen, so the reader can change to another', m.open && JSON.stringify(m.items) === JSON.stringify(['default', 'acceptEdits', 'plan', 'auto', 'bypassPermissions*<']), m);
await page.shot('session-bypass-running-mode-menu.png');
await page.key('Escape');
await afterMenu();

await show('bypass-stored');
await intoPanel();
r = await row();
warn = await warning();
const offers = await js(`!!${contBtn}`);
mk = await mark();
check('a stored session that ran with it: Continue is offered; the row shows Next session and the mode a new session starts with (Mode Auto, no triangle), Chrome On as it ran; the card says on a line of its own above the buttons, at the card\'s text edge, that Continue resumes it in Bypass permissions',
  offers && r[0] === 'Next session' && r.includes('Auto') && r.includes('Chrome On') && mk === null && warned(warn, 'line', CONTINUES), { offers, r, mk, warn });
await until(() => js(`(() => { const b = ${contBtn}; return !!b && slk.keyStill(b, performance.now()); })()`));
from = s.posts.length;
await page.key('c');
await sleep(250);
sent = posts(from).filter((p) => p.type === 'continue-session');
check('c continues it, naming what the card said Continue resumes with: the row\'s options, in bypassPermissions', sent.length === 1 && targetAnd(sent[0], 'shown') && sent[0].shown === 'fable/high/bypassPermissions/folder/on/fast', sent);
from = s.posts.length;
await page.key('s');
await sleep(250);
sent = posts(from).filter((p) => p.type === 'start-session');
check('s on that card starts a new session with the row it shows, in the thread\'s own mode: no step in between, no bypassPermissions', sent.length === 1 && targetAnd(sent[0], 'shown') && sent[0].shown === 'fable/high/auto/folder/on/fast', sent);

// No row asks for a choice that sends nothing. On the stopped card's
// row Bypass permissions is not the chosen mode, so choosing it is sent
// (the page sends no choice of the item marked chosen).
await show('bypass-stored');
await intoPanel();
await page.key('p');
await untilItemStill();
m = await menu();
await page.key('j');
from = s.posts.length;
await page.key('Enter');
await afterMenu();
await sleep(250);
sent = posts(from);
check('on that row the Mode menu marks Auto as chosen, and Bypass permissions chosen there is sent (set-session-option mode bypassPermissions)',
  JSON.stringify(m.items) === JSON.stringify(['default', 'acceptEdits', 'plan', 'auto*<', 'bypassPermissions']) && sent.length === 1 && sent[0].type === 'set-session-option' && sent[0].option === 'mode' && sent[0].value === 'bypassPermissions', { m, sent });
// A thread whose config.toml names it as the default: the row shows it
// and slk refuses the start until the reader chooses a mode. No mode is
// marked chosen, so Bypass permissions chosen there is sent too.
await before('bypass-default');
r = await row();
warn = await warning();
await page.key('p');
await untilItemStill();
m = await menu();
for (let i = 0; i < 4; i++) await page.key('j');
const atBypass = await js("document.querySelector('.sp-menu .sp-oi.at')?.dataset.value");
from = s.posts.length;
await page.key('Enter');
await afterMenu();
await sleep(250);
sent = posts(from);
check('a thread whose config names Bypass permissions as the default: the row says it with its warning, the Mode menu marks no mode as chosen, and Bypass permissions chosen there is sent',
  r.includes('Bypass permissions') && warned(warn, 'card') && JSON.stringify(m.items) === JSON.stringify(['default<', 'acceptEdits', 'plan', 'auto', 'bypassPermissions']) && atBypass === 'bypassPermissions'
  && sent.length === 1 && sent[0].type === 'set-session-option' && sent[0].option === 'mode' && sent[0].value === 'bypassPermissions', { r, warn, m, atBypass, sent });

// The same thread once that session's record is gone: slk reads the
// thread's kept options, which never hold it.
await before('bypass-next');
r = await row();
warn = await warning();
await untilStartStill();
from = s.posts.length;
await page.key('s');
await sleep(250);
sent = posts(from).filter((p) => p.type === 'start-session');
check('the thread\'s next panel after a session that ran with it starts on Auto, with no warning, and its start names no bypassPermissions',
  r.includes('Auto') && warn === null && sent.length === 1 && sent[0].shown === 'fable/high/auto/folder/on/fast' && !JSON.stringify(sent).includes('bypass'), { r, warn, sent });

// At each width the warning is inside the panel, where it belongs, and
// what the box's foot row says and the foot's folder start where the
// box's text does; under 1100 px the panel sits under the thread. A menu
// is a popover 6 px over its chip: its left edge at the chip's where it
// then ends inside the box, else its right edge at the box's. The mode
// menu is as wide as its longest row, and the model's picker has one
// size: 552 px, T3 Code's picker's, or the box's width in a box narrower
// than that, where it is flush with the box's two edges.
// place is the open menu's box beside its chip's and the message box's.
const place = (option) => js(`(() => { const m = document.querySelector('.sp-menu').getBoundingClientRect(), b = document.querySelector('#session .sp-opt[data-option="${option}"]').getBoundingClientRect(), box = document.querySelector('#session .sp-boxrow').getBoundingClientRect();
  const longest = Math.max(...[...document.querySelectorAll('.sp-menu .sp-oi, .sp-menu .sp-ml')].map((i) => { const r = document.createRange(); r.selectNodeContents(i); return Math.max(...[...r.getClientRects()].map((q) => q.right)); }));
  return { width: Math.round(m.width), at: Math.abs(m.left - b.left) < 1 && m.right <= box.right + 0.5 ? 'chip' : Math.abs(m.right - box.right) < 1 && b.left + m.width > box.right ? 'box end' : '', over: Math.round(10 * (b.top - m.bottom)) / 10,
    inBox: m.left >= box.left - 0.5 && m.right <= box.right + 0.5, inWindow: m.left >= 0 && m.right <= innerWidth && m.top >= 0 && m.bottom <= innerHeight, slack: Math.round(m.right - longest), boxWidth: Math.round(box.width) }; })()`);
const modelWidths = {};
for (const w of [760, 1200, 1440, 1600]) {
  await page.size(w, 900);
  await show('stopped');
  await intoPanel();
  let e = await edges();
  check(`${w}: a stopped session, one left edge: the box's text, Next session under it, the foot's folder`, e.lines.length === 1 && oneEdge(e), e);
  await page.key('p');
  await until(async () => (await menu()).open);
  let pl = await place('mode');
  check(`${w}: the mode menu with Bypass permissions is whole inside the window and the box's width, 6 px over its chip, its left edge at the chip's or its right edge at the box's, and as wide as its longest row`,
    pl.inWindow && pl.at && pl.over === 6 && pl.inBox && pl.slack <= 36 && (await menu()).items.length === 5, { pl, m: await menu() });
  await page.shot(`session-bypass-menu-${w}.png`);
  await page.key('Escape');
  await afterMenu();
  await page.key('m');
  await until(async () => (await menu()).open);
  pl = await place('model');
  modelWidths[w] = [pl.width];
  // A box narrower than the picker (a panel at its narrowest): the
  // picker is the box's width.
  check(`${w}: the model's picker is whole inside the window, 6 px over its chip, 552 px wide or the box's width where the box is narrower, and inside the box`, pl.inWindow && pl.inBox && pl.at && pl.over === 6 && pl.width === Math.min(552, pl.boxWidth), pl);
  await page.shot(`session-model-menu-${w}.png`);
  await page.key('Escape');
  await afterMenu();
  await before('bypass-picked');
  warn = await warning();
  e = await edges();
  check(`${w}: chosen before Start, the warning is inside the panel, beside Start, and the one left edge holds`, warned(warn, 'card') && marked(await mark()) && oneEdge(e), { warn, e });
  await page.shot(`session-bypass-picked-${w}.png`);
  await page.key('m');
  await until(async () => (await menu()).open);
  modelWidths[w].push((await place('model')).width);
  await page.key('Escape');
  await afterMenu();
  await before('fast-went-off-bypass');
  warn = await warning();
  e = await edges();
  const noted = await js("document.querySelector('#session .sp-says .sp-onote')?.textContent || ''");
  check(`${w}: the row's line "Fast mode is off" with Bypass permissions chosen: the line over "Next session" at the one left edge, the warning beside Start`,
    noted === 'Fast mode is off: Opus 5.6 has none.' && JSON.stringify(e.lines.map(([what]) => what)) === JSON.stringify(['sp-onote', 'sp-next']) && oneEdge(e) && warned(warn, 'card'), { noted, e, warn });
  await page.shot(`session-fast-off-bypass-${w}.png`);
  await page.key('m');
  await until(async () => (await menu()).open);
  modelWidths[w].push((await place('model')).width);
  await page.key('Escape');
  await afterMenu();
  for (const st of ['bypass-running', 'bypass-stored']) {
    await show(st);
    warn = await warning();
    e = await edges();
    if (st === 'bypass-stored') storedOrder[w] = await cardOrder();
    check(`${w}: ${st}, the warning is inside the panel, ${st === 'bypass-stored' ? 'on its own line above the buttons, at the card\'s text edge, breaking only after its colon' : 'at the left of the box\'s foot row'}, and the one left edge holds`,
      (st === 'bypass-stored' ? warned(warn, 'line', CONTINUES) : warned(warn, 'row')) && oneEdge(e), { warn, e });
    await page.shot(`session-${st}-${w}.png`);
  }
  await intoPanel();
  await page.key('m');
  await until(async () => (await menu()).open);
  modelWidths[w].push((await place('model')).width);
  await page.key('Escape');
  await afterMenu();
  check(`${w}: the model's picker has one size whatever is chosen and whatever the model has (a stopped session on Opus, before a start on Fable with Fast, on Opus with none, a stored session)`, new Set(modelWidths[w]).size === 1, modelWidths[w]);
}
// The panel at its narrowest (1200): a session running in Bypass
// permissions says its warning in the box's foot row, and the row's
// chips stay on one line, each whole, inside the box.
await page.size(1200, 900);
await show('bypass-running');
let narrow = await js(`(() => { const box = document.querySelector('#session .sp-boxrow').getBoundingClientRect(), cs = [...document.querySelectorAll('#session .sp-ctls .sp-opt, #session .sp-ctls .sp-send')].map((c) => c.getBoundingClientRect());
  const mid = (r) => (r.top + r.bottom) / 2; return { level: cs.every((r) => Math.abs(mid(r) - mid(cs[0])) < 1), inside: cs.every((r) => r.left >= box.left && r.right <= box.right), gaps: cs.slice(1).every((r, i) => r.left >= cs[i].right - 0.5),
    cut: [...document.querySelectorAll('#session .sp-ctls .sp-opt b')].filter((b) => b.getClientRects().length && b.scrollWidth > b.clientWidth).map((b) => b.textContent), tight: document.querySelector('#session .sp-ctls').dataset.tight }; })()`);
warn = await warning();
check('1200: a session running in Bypass permissions, the warning at the left of the box\'s foot row and the model\'s chip, the mode\'s and Send on one line, in order, inside the box, no name cut', warned(warn, 'row') && narrow.level && narrow.inside && narrow.gaps && !narrow.cut.length, { narrow, warn });
// End session keeps its name at that width, in every state word.
for (const st of ['asks', 'working', 'following', 'reconnecting']) {
  await show(st);
  const head = await js(`(() => { const h = document.querySelector('#session .sp-head'), nm = h.querySelector('.sp-end .nm'), end = h.querySelector('.sp-end').getBoundingClientRect(), word = h.querySelector('.st').getBoundingClientRect(), p = document.getElementById('session').getBoundingClientRect();
    return { name: nm?.getClientRects().length ? nm.textContent : '', word: h.querySelector('.st').textContent, clear: word.right <= end.left + 0.5, inside: h.querySelector('[data-action="panel"]').getBoundingClientRect().right <= p.right, width: Math.round(p.width) }; })()`);
  check(`1200, ${st}: End session shows its name beside its shape, clear of the state word`, head.name === 'End session' && head.clear && head.inside, head);
  if (st === 'asks') await page.shot('session-head-1200.png');
}
// A short window under 1100 px: the panel is under the thread. The box,
// the whole row, the foot, and the card's buttons with its warning stay
// on screen above the key line: the card becomes one row, its first
// line (why it stopped, or "No session yet.") at the left of its
// buttons, without claude's stderr, then the panel takes the height it
// needs from the thread. An ask's card stays whole.
for (const [w, h] of [[960, 520], [760, 600]]) {
  await page.size(w, h);
  await before('bypass-picked');
  warn = await warning();
  let v = await inView();
  check(`${w}x${h}: chosen before Start, the box, the row, the foot, Start and the warning beside it are all on screen, with "No session yet." at the left of their row and the same space above the row as under it`, warned(warn, 'card') && allInView(v) && oneRow(v, 'No session yet.'), { warn, v });
  await page.shot(`session-bypass-picked-${w}x${h}.png`);
  await before('fast-went-off-bypass');
  warn = await warning();
  v = await inView();
  check(`${w}x${h}: with the row's line "Fast mode is off" too, all of it is on screen`, warned(warn, 'card') && allInView(v) && oneRow(v, 'No session yet.'), { warn, v });
  await page.shot(`session-fast-off-bypass-${w}x${h}.png`);
  await show('bypass-stored');
  warn = await warning();
  v = await inView();
  storedOrder[`${w}x${h}`] = await cardOrder();
  check(`${w}x${h}: a stored session that ran with it, the row, the foot, both buttons and the warning's line over them are all on screen, with "Stopped by you." at the left of the buttons' row, and no box under the card to say "The session stopped" again`, warned(warn, 'line', CONTINUES) && allInView(v, false) && oneRow(v, 'Stopped by you.'), { warn, v });
  await page.shot(`session-bypass-stored-${w}x${h}.png`);
  await show('bypass-running');
  warn = await warning();
  v = await inView();
  check(`${w}x${h}: a session running with it, the box, the row with the warning after the mode and the foot are all on screen`, warned(warn, 'row') && allInView(v), { warn, v });
  await page.shot(`session-bypass-running-${w}x${h}.png`);
  await show('crashed');
  v = await inView();
  check(`${w}x${h}: a session that crashed (its card has claude's stderr), the row, the foot and Start a new session are all on screen, with "Claude Code exited with code 3." at the left of the button's row, and no box under the card to say "The session stopped" again`, allInView(v, false) && v.press === true && oneRow(v, 'Claude Code exited with code 3.'), v);
  await page.shot(`session-crashed-${w}x${h}.png`);
  await show('asks');
  v = await inView();
  check(`${w}x${h}: a session that asks, the whole ask, the box, the row and the foot are all on screen`, allInView(v) && v.ask === true, v);
  await page.shot(`session-asks-${w}x${h}.png`);
}
check('a stored session that ran in Bypass permissions says its card in one order at every size: the warning, why it stopped, the buttons', Object.keys(storedOrder).length === 6 && Object.values(storedOrder).every((o) => o === 'warning, why, buttons'), storedOrder);
await page.size(1440, 900);
// The same card in a tall window is whole: why in its first line, then
// claude's stderr, then the button. The head's word is "Stopped".
await show('crashed');
const tall = await js(`(() => { const c = document.querySelector('#session .sp-stopped'), t = (sel) => c.querySelector(sel)?.textContent.trim() ?? null;
  return { short: c.classList.contains('sp-short'), why: t('.sp-why'), stderr: c.querySelector('.sp-stderr')?.getClientRects().length ? t('.sp-stderr') : null, button: t('.sp-btn'), head: document.querySelector('#session .sp-head .st').textContent.trim() }; })()`);
check('1440x900: a crashed session\'s card is whole: "Claude Code exited with code 3." and nothing after it in its first line, claude\'s stderr, then Start a new session', !tall.short && tall.why === 'Claude Code exited with code 3.' && tall.stderr === 'fake: something broke <here>\nfake: second line' && tall.button === 'Start a new sessions' && tall.head === 'Stopped', tall);
await page.shot('session-crashed-1440.png');

// ---------- A hint on the key line is whole or gone at every width ----------
// Each state's keys, in the panel: the session's own acts first. A line
// too narrow for every hint drops hints whole from its end, never a
// hint's words alone. Before Scroll the line names o, "Open", while a
// fold of the transcript is whole in its view (oOf, measured here); a
// running turn's line is no fold, its work is open under it.
const line = () => js("[...document.querySelectorAll('#hints > *')].map((h) => ({ keys: [...h.querySelectorAll('kbd')].map((k) => k.textContent).join(' '), word: [...h.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join('') }))");
const oOf = () => js(`(() => { const t = document.querySelector('#session .sp-scroll'); if (!t?.getClientRects().length) return ''; const v = t.getBoundingClientRect();
  const d = [...t.querySelectorAll('details[data-fold]:not(.sp-turnfold[data-live]) > summary')].filter((r) => { const b = r.getBoundingClientRect(); return r.checkVisibility() && b.top >= v.top && b.bottom <= v.bottom; }).at(-1)?.parentElement;
  return !d ? '' : d.open ? 'Fold' : 'Open'; })()`);
const START = ['m p W b', 'Model, mode, where, Chrome'], RUNS = [['X', 'End session'], ['m p', 'Model, mode'], ['s', 'Hide']], LAST = [['j k', 'Scroll'], ['Esc', 'Back to the thread']];
const LINES = {
  'before a start': [['s', 'Start'], START, ...LAST],
  following: [['i', 'Write'], ...RUNS, ...LAST],
  working: [['i', 'Write'], ['x', 'Interrupt'], ...RUNS, ...LAST],
  asks: [['y', 'Allow'], ['n', 'Deny'], ['i', 'Write'], ...RUNS, ...LAST],
  'bypass-stored': [['c', 'Continue'], ['s', 'Start a new session'], START, ...LAST],
  stopped: [['s', 'Start a new session'], START, ...LAST],
};
// escRight is the "Esc Sidebar" hint at the line's right, before All
// keys: whether it shows.
const escRight = () => js("!!document.querySelector('#keyline .ts-esc')?.getClientRects().length");
const got = {}, twoEsc = [];
for (const [w, h] of [[1440, 900], [1200, 900], [960, 520], [760, 900]]) {
  await page.size(w, h);
  for (const st of Object.keys(LINES)) {
    if (st === 'before a start') await before('prestart');
    else {
      await show(st);
      await page.endHold();
      await intoPanel();
    }
    (got[st] ??= {})[`${w}x${h}`] = { line: await line(), o: await oOf() };
    if (await escRight()) twoEsc.push(`${st} ${w}x${h}`);
    if (w === 760 || (w === 960 && st === 'bypass-stored')) await page.shot(`session-keyline-${st.replace(/ /g, '-')}-${w}x${h}.png`);
  }
}
for (const [st, keys] of Object.entries(LINES)) {
  // The state's full line where o has a fold: o before Scroll.
  const fullOf = (o) => (o ? [...keys.slice(0, -LAST.length), ['o', o], ...LAST] : keys);
  const wide = got[st]['1440x900'].line.map((x) => [x.keys, x.word]);
  // At each width the line is the first hints of the full line, each with its keys and its words.
  const whole = Object.values(got[st]).every(({ line: l, o }) => l.length > 0 && JSON.stringify(l.map((x) => [x.keys, x.word])) === JSON.stringify(fullOf(o).slice(0, l.length)));
  const shown = Object.fromEntries(Object.entries(got[st]).map(([size, { line: l, o }]) => [size, { o, line: l.map((x) => `${x.keys} ${x.word}`.trim()) }]));
  check(`${st}: the key line names ${keys.map(([k]) => k).join(', ')} with every word at 1440, and o before Scroll where a fold is in view; at 1200, 960x520 and 760 a line too narrow drops hints whole from its end, never a hint's words alone`,
    JSON.stringify(wide) === JSON.stringify(fullOf(got[st]['1440x900'].o)) && whole, { wide, shown });
}
check('at 1440 the key line names "o Open" where the transcript shows a fold (following, stopped) and no o where it holds none (working, asks, before a start)',
  ['following', 'stopped'].every((st) => got[st]['1440x900'].o === 'Open') && ['working', 'asks', 'before a start'].every((st) => got[st]['1440x900'].o === ''),
  Object.fromEntries(Object.entries(got).map(([st, g]) => [st, g['1440x900'].o])));
check('with the keys in the panel the line has one Esc, its own "Back to the thread": "Esc Sidebar" is not at its right, in any of those states at any of those sizes', !twoEsc.length, twoEsc);
await page.size(1440, 900);
// Esc from the panel goes to the thread, where "Esc Sidebar" shows
// again; Esc from there goes to the sidebar. In the panel's box the
// line's one Esc is "Stop writing".
await show('following');
await page.endHold();
await intoPanel();
const esc = [{ panel: await js('slk.session.active()'), right: await escRight(), line: (await line()).filter((x) => x.keys === 'Esc').map((x) => x.word) }];
await page.shot('session-esc-1-panel.png');
await page.key('i');
esc.push({ box: await js("document.activeElement === document.getElementById('session-box')"), right: await escRight(), line: (await line()).filter((x) => x.keys === 'Esc').map((x) => x.word) });
await page.key('Escape');
await page.key('Escape');
esc.push({ panel: await js('slk.session.active()'), thread: await js('slk.col === thread && !slk.pinnedList.active()'), right: await escRight(), line: (await line()).filter((x) => x.keys === 'Esc').map((x) => x.word) });
await page.shot('session-esc-2-thread.png');
await page.key('Escape');
esc.push({ sidebar: await js('slk.pinnedList.active()'), right: await escRight() });
await page.shot('session-esc-3-sidebar.png');
check('Esc in the panel goes back to the thread, where the line shows "Esc Sidebar" again, and Esc there goes to the sidebar; in the panel and in its box the line has its own Esc alone',
  esc[0].panel && !esc[0].right && JSON.stringify(esc[0].line) === JSON.stringify(['Back to the thread']) && esc[1].box && !esc[1].right && JSON.stringify(esc[1].line) === JSON.stringify(['Stop writing'])
  && !esc[2].panel && esc[2].thread && esc[2].right && !esc[2].line.length && esc[3].sidebar, esc);
// All keys names what m holds.
await show('following');
await page.endHold();
await intoPanel();
await page.key('?');
await sleep(250);
const allKeys = await js(`[...[...document.querySelectorAll('.allkeys section')].find((x) => x.querySelector('h3').textContent === 'Claude Code panel')?.querySelectorAll('.row') || []].map((x) => x.querySelector('.keys').textContent.replace(/\\s+/g, '') + ' ' + x.querySelector('.what').textContent)`);
check('All keys says m is the model, effort and speed, p the permission mode, W and b where it runs and Chrome before a session starts',
  allKeys.includes('m Model, effort and speed') && allKeys.includes('p Permission mode') && allKeys.includes('Wb Where it runs and Chrome, before a session starts'), allKeys);
await page.shot('session-all-keys.png');
// The panel's part of it, in view: each key is listed once there.
const panelKeys = await js(`(() => { const sec = [...document.querySelectorAll('.allkeys section')].find((x) => x.querySelector('h3').textContent === 'Claude Code panel'); sec.scrollIntoView({ block: 'center' });
  const r = sec.getBoundingClientRect(), box = sec.closest('.allkeys').getBoundingClientRect(); const keys = [...sec.querySelectorAll('.row .keys kbd')].map((k) => k.textContent);
  return { inView: r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5 && r.top >= 0 && r.bottom <= innerHeight, keys, twice: keys.filter((k, i) => keys.indexOf(k) !== i) }; })()`);
await sleep(150);
check('the panel\'s part of All keys fits in view once scrolled to, and names each of its keys once: no key there means two things', panelKeys.inView && !panelKeys.twice.length && panelKeys.keys.includes('m') && panelKeys.keys.includes('Esc'), panelKeys);
await page.shot('session-all-keys-panel.png');
await page.key('Escape');
await sleep(250);

// ---------- The models' names ----------
// A session that said its model reads as that model's name; with no
// list from Claude Code the row and the menu read as the plain aliases.
await show('named');
await intoPanel();
r = await row();
check('a running session reads as the model it said it runs on (claude-opus-5-6: Opus 5.6)', r[0] === 'Opus 5.6 High', r);
await page.shot('session-options-model-named.png');
await show('unnamed');
await page.endHold();
await toThread();
await page.key('s');
await until(() => js(`!!${startBtn}`));
r = await row();
await page.key('m');
named = await names();
check('with no list from Claude Code the button and the menu read as the plain names, no version guessed',
  /^Opus( \w+)?$/.test(r[1]) && JSON.stringify(named) === JSON.stringify(['Default', 'Opus', 'Sonnet', 'Haiku', 'Fable']), { r, named });
await page.shot('session-options-model-unnamed-menu.png');
await page.key('Escape');
await afterMenu();
for (const w of [760, 1440]) {
  await page.size(w, 900);
  await show('stopped');
  await page.endHold();
  await intoPanel();
  await page.key('m');
  const fit = await js(`(() => { const m = document.querySelector('.sp-menu').getBoundingClientRect(); return { inside: m.left >= 0 && m.right <= innerWidth && m.top >= 0 && m.bottom <= innerHeight,
    whole: [...document.querySelectorAll('.sp-menu .sp-oi .sp-oil')].every((i) => i.scrollWidth <= i.clientWidth + 1) }; })()`);
  lay2 = await cols();
  check(`${w}: the model menu with its names is inside the window, its two lists side by side, no name cut`, (await menu()).open && fit.inside && fit.whole && lay2.beside, { fit, lay2 });
  await page.shot(`session-options-model-names-${w}.png`);
  await page.key('Escape');
  await afterMenu();
}
await page.size(1440, 900);

// ---------- The controls at three widths ----------
// The model's chip (with its effort) and the mode's are on one line with
// Send, at the box's right end (a stopped session's box has no Send);
// where it runs and Chrome are under the box, together, on the folder's
// line where there is room and on the line under it where there is not.
for (const st of ['stopped', 'following']) {
  for (const w of [1200, 1440, 1600]) {
    await page.size(w, 900);
    await show(st);
    const lay = await js(`(() => { const R = (sel) => [...document.querySelectorAll('#session ' + sel)].filter((e) => e.getClientRects().length).map((e) => e.getBoundingClientRect()); const mid = (r) => Math.round((r.top + r.bottom) / 2);
      const p = document.getElementById('session').getBoundingClientRect(), box = document.querySelector('#session .sp-boxrow').getBoundingClientRect(), row = R('.sp-ctls .sp-opt, .sp-ctls .sp-send'), foot = R('.sp-foot .sp-in, .sp-foot .sp-opt');
      return { row: row.map(mid), order: row.every((r, i) => !i || r.left >= row[i - 1].right - 0.5), end: Math.round(box.right - row.at(-1).right), foot: foot.map(mid), under: foot.every((r) => r.top >= box.bottom),
        inside: [...row, ...foot].every((r) => r.left >= p.left && r.right <= p.right + 0.5), effort: !!document.querySelector('#session .sp-opt .sp-also[data-option="effort"]')?.getClientRects().length }; })()`);
    check(`${st} ${w}: the model's chip with its effort${st === 'stopped' ? ' and the mode\'s' : ', the mode\'s and Send'} on one line at the box's right end; under the box the folder, then where it runs and Chrome together on its line or on the next, nothing outside the panel`,
      lay.row.length === (st === 'stopped' ? 2 : 3) && new Set(lay.row).size === 1 && lay.order && lay.end <= 14 && lay.effort && lay.foot.length === 3 && lay.foot[1] === lay.foot[2] && lay.foot[0] <= lay.foot[1] && lay.under && lay.inside, lay);
    await page.shot(`session-options-row-${st}-${w}.png`);
  }
}
await page.size(1440, 900);

// ---------- Chrome ----------
// On a Mac with Claude in Chrome, b on a stopped session opens On or Off;
// on one without, the row says it is not available and b opens nothing;
// while a session runs it is set at start.
await show('stopped');
await intoPanel();
await page.key('b');
m = await menu();
check('b on a stopped session opens Chrome, with no heading over its list (its chip says Chrome): On (chosen), with the sentence that says what On does under its name, or Off', m.open && m.label === '' && JSON.stringify(m.items) === JSON.stringify(['on*<', 'off'])
  && JSON.stringify(await js("[...document.querySelectorAll('.sp-menu .sp-oi')].map((i) => i.textContent)")) === JSON.stringify(['OnClaude Code can use your browser for this session.', 'Off']), m);
await page.shot('session-options-chrome-menu.png');
await page.key('Escape');
await afterMenu();
await page.shot('session-options-chrome-on.png');
await show('nochrome');
// The stopped session's panel went with the keys in it: the page holds
// them (slk moved), and the reader ends the hold.
await page.endHold();
await toThread();
await page.key('s');
await until(() => js(`!!${startBtn}`));
r = await row();
from = s.posts.length;
await page.key('b');
await sleep(150);
check('on a Mac without Claude in Chrome the row says "Chrome Not available on this Mac", and b opens nothing and says why',
  r.includes('Chrome Not available on this Mac') && !(await menu()).open && !posts(from).some((p) => p.type === 'set-session-option') && (await toasts()).includes('not set up on this Mac'), { r, toasts: await toasts() });
await page.shot('session-options-chrome-not-available.png');
// Before the claude host said whether this Mac has it, the row says slk
// is checking, not that the Mac has none; b opens nothing and says so.
await toastGone();
await show('chrome-checking');
r = await row();
from = s.posts.length;
await page.key('b');
await sleep(150);
check('before the claude host said whether this Mac has Claude in Chrome the row says "Chrome Checking…", and b opens nothing and says slk is asking',
  r.includes('Chrome Checking…') && !(await menu()).open && !posts(from).some((p) => p.type === 'set-session-option') && (await toasts()).includes('slk is asking the claude host whether this Mac has Claude in Chrome.'), { r, toasts: await toasts() });
await page.shot('session-options-chrome-checking.png');
// A stopped session that ran without Chrome, on a Mac that has it: the
// row is the next session's and says On, and the card says Continue
// resumes the session as it ran. Each key sends what its words say.
await show('ended-chrome-differs');
await page.endHold();
await intoPanel();
r = await row();
const resumes = await js("[...document.querySelectorAll('#session .sp-stopped .sp-cnote')].filter((e) => e.getClientRects().length).map((e) => e.textContent)");
check('a stopped session that ran without Chrome: the row shows Next session with Chrome On, and the card says "Continue resumes it without Chrome, as it ran."',
  r[0] === 'Next session' && r.includes('Chrome On') && JSON.stringify(resumes) === JSON.stringify(['Continue resumes it without Chrome, as it ran.']), { r, resumes });
await page.shot('session-options-chrome-continue-differs.png');
await until(() => js(`(() => { const b = ${contBtn}; return !!b && slk.keyStill(b, performance.now()); })()`));
from = s.posts.length;
await page.key('c');
await sleep(250);
sent = posts(from).filter((p) => p.type === 'continue-session');
check('c continues it without Chrome, as the card said', sent.length === 1 && targetAnd(sent[0], 'shown') && sent[0].shown === 'opus/high/auto/folder/off', sent);
from = s.posts.length;
await page.key('s');
await sleep(250);
sent = posts(from).filter((p) => p.type === 'start-session');
check('s on that card starts a new session with Chrome, as the row said', sent.length === 1 && targetAnd(sent[0], 'shown') && sent[0].shown === 'opus/high/auto/folder/on', sent);
await show('following');
await intoPanel();
from = s.posts.length;
await page.key('b');
plainly = await saysPlainly('Chrome is set at start.');
await sleep(150);
await page.shot('session-options-running-b.png');
check('while a session runs, b opens nothing and says "Chrome is set at start." in a plain toast', !(await menu()).open && !posts(from).length && plainly, { open: (await menu()).open, sent: posts(from), plainly, toast: await toasts() });
await page.shot('session-options-chrome-off.png');

// ---------- A key typed right after a menu's choice acts nowhere ----------
// X (Stop) pressed just after Enter chose a model was typed fast after
// the choice: it stops nothing, and the model's picker, where a key that
// is not the picker's does nothing, stays open. X just after Esc closed
// the picker stops nothing either. Once the quiet time passed, it does.
await show('following');
await intoPanel();
await page.key('m');
await untilItemStill();
from = s.posts.length;
await page.key('j');
const modelChosen = menuChooses();
await page.key('Enter');
await page.key('X', { unseen: true, at: after(await modelChosen, 20) });
await sleep(200);
const fastX = posts(from).filter((p) => p.type === 'stop-session');
const openAfterX = (await menu()).open;
await page.endHold();
const pickerCloses = page.whenTrue(`!${menuIsOpen}`);
await page.key('Escape');
await page.key('X', { unseen: true, at: after(await pickerCloses, 20) });
await sleep(200);
const closedX = posts(from).filter((p) => p.type === 'stop-session');
await page.endHold();
await afterMenu();
await page.key('X');
await sleep(250);
const slowX = posts(from).filter((p) => p.type === 'stop-session');
check('X typed right after a model\'s choice stops nothing and leaves the picker open; X typed right after Esc closed the picker stops nothing; X after the quiet time stops the session',
  !fastX.length && openAfterX && !closedX.length && slowX.length === 1, { fastX, openAfterX, closedX, slowX });

// ---------- A key meant for the panel after it went ----------
// slk draws no session for the thread with the keys in the panel: the
// page says nothing of it, and m, e, p, w and W then do what each does
// in the thread, where the keyboard is: e settles the thread (its toast
// offers Undo), the others send nothing (m asks for a mark's letter, w
// opens the snooze menu).
for (const k of ['m', 'e', 'p', 'w', 'W']) {
  await show('following');
  await intoPanel();
  state.session = fx('following', 'session').replace(`data-thread="${OPEN}"`, `data-thread="${CH}/1.000999"`);
  s.push('session');
  await until(async () => !(await panelShows()));
  from = s.posts.length;
  await page.key(k, { unseen: true });
  await sleep(250);
  const gone = { sent: s.posts.slice(from).map((p) => p.type), notice: await js("document.body.innerText.match(/Keys held|slk moved|on its own|Go on/g) || []"), top: await js("slk.top()?.name || ''") };
  console.log(`INFO ${k} after slk took the panel away: ${JSON.stringify(gone)}`);
  check(`${k} meant for the panel after slk took it away: nothing is said of it, and it does what ${k} does in the thread (${k === 'e' ? 'it settles the thread' : 'it sends nothing'})`, !gone.notice.length && JSON.stringify(gone.sent) === JSON.stringify(k === 'e' ? ['settle-thread'] : []), gone);
  await page.key('Escape');
  await sleep(100);
  state.session = null;
}

// ---------- Fast mode ----------
// prestartOf shows the panel of the thread before its first session, as
// the fixture name draws it, with the keys in it.
const prestartOf = async (name, session = null) => {
  if (await panelShows()) await page.asReader(`(slk.session.toggle(${JSON.stringify(OPEN)}), true)`);
  await show(name, session);
  await page.endHold();
  await toThread();
  if (!(await panelShows())) await page.key('s');
  await until(() => js(`!!${startBtn}`));
};
// lists is the model's picker as it lies: each list's label, the first
// two side by side (beside), and the speed in a foot row under both, as
// wide as the picker (foot).
const lists = () => js(`(() => { const m = document.querySelector('.sp-menu').getBoundingClientRect(); const c = [...document.querySelectorAll('.sp-menu .sp-mc')].map((e) => ({ label: e.querySelector('.sp-ml').textContent, r: e.getBoundingClientRect() }));
  return { labels: c.map((x) => x.label), foot: c.length === 3 && c[2].r.top >= Math.max(c[0].r.bottom, c[1].r.bottom) - 1 && Math.abs(c[2].r.width - m.width) < 3, beside: c.length >= 2 && c[1].r.left >= c[0].r.right - 1 && Math.abs(c[1].r.top - c[0].r.top) < 1 }; })()`);
// speed is the picker's foot row: its words in order (the label, each
// value with a check before the chosen one, the sentence after), and
// whether the two values touch as one switch, level with the label.
const speed = () => js(`(() => { const c = document.querySelectorAll('.sp-menu .sp-mc')[2]; if (!c) return null; const its = [...c.querySelectorAll('.sp-oi, .sp-ox')], rs = its.map((i) => i.getBoundingClientRect()), lab = c.querySelector('.sp-ml').getBoundingClientRect(), mid = (r) => (r.top + r.bottom) / 2;
  return { says: [...c.children].filter((e) => e.getClientRects().length).map((e) => (e.matches('.sp-oi, .sp-ox') ? getComputedStyle(e, '::before').content.replace(/"|none/g, '') : '') + e.textContent), end: its.map((i) => getComputedStyle(i, '::after').display),
    off: its.map((i) => [i.matches('.sp-oi') ? 'item' : 'no item', i.getAttribute('aria-disabled') || '', getComputedStyle(i).opacity < 1 ? 'dim' : '', getComputedStyle(i).cursor].join(' ').replace(/ +/g, ' ').trim()), height: Math.round(c.getBoundingClientRect().height), cutLine: [...c.querySelectorAll('.sp-oln')].some((l) => l.scrollWidth > l.clientWidth || l.getClientRects().length !== 1),
    one: rs.length === 2 && Math.abs(rs[1].left - rs[0].right) <= 1.5 && Math.abs(mid(rs[0]) - mid(lab)) <= 1.5 && lab.right <= rs[0].left, bolt: !!c.querySelector('.sp-oi[data-value="on"] svg')?.getClientRects().length }; })()`);
const fastBtn = () => js(`(() => { const a = document.querySelector('#session .sp-opt[data-option="model"] .sp-also[data-option="fast"]'); return a ? { text: a.textContent, bolt: !!a.querySelector('svg') && a.querySelector('svg').getBoundingClientRect().width > 0 } : null; })()`);
await prestartOf('fast-off');
r = await row();
await page.key('m');
m = await menu();
let ls = await lists();
let spd = await speed();
check('a model Claude Code lists with fast mode (Fable 5.2): the chip names no speed while it is Standard, and the picker\'s foot row under Model and Effort is the speed: the word Speed, then Standard (chosen, with the check before it) and Fast (with a bolt) as one switch, then what Fast costs',
  r[1] === 'Fable 5.2 High' && !(await fastBtn()) && JSON.stringify(ls.labels) === JSON.stringify(['Model', 'Effort', 'Speed']) && ls.beside && ls.foot
  && JSON.stringify(m.items.slice(9)) === JSON.stringify(['fast:off*', 'fast:on']) && JSON.stringify(spd.says) === JSON.stringify(['Speed', '✓Standard', 'Fast', 'Faster answers, at a higher price.']) && spd.one && spd.bolt && spd.end.every((d) => d === 'none'), { r, ls, m, spd });
await page.shot('session-options-fast-menu.png');
await page.key('ArrowRight');
await page.key('ArrowRight');
m = await menu();
const atSpeed = m.items[9] === 'fast:off*<';
await page.key('j');
await untilItemStill();
from = s.posts.length;
await page.key('Enter');
await afterMenu();
await sleep(250);
sent = posts(from);
check('→ → takes the keyboard to the speed; j then Enter on Fast sends set-session-option fast on, the Target and nothing else, and closes the menu',
  atSpeed && sent.length === 1 && sent[0].type === 'set-session-option' && sent[0].option === 'fast' && sent[0].value === 'on' && targetAnd(sent[0], 'option', 'value') && !(await menu()).open, { m, sent });

await prestartOf('fast-on');
r = await row();
let fb = await fastBtn();
check('with Fast chosen the chip says it after the model and the effort, in a word with a bolt: Fable 5.2 High Fast', r[1] === 'Fable 5.2 High Fast' && fb?.text === 'Fast' && fb.bolt, { r, fb });
await page.shot('session-options-fast-on.png');
await page.key('m');
m = await menu();
spd = await speed();
const fastRowHeight = spd.height;
check('its picker shows Fast chosen in the speed\'s row: the check is before Fast, and what Fast costs is one whole line', JSON.stringify(m.items.slice(9)) === JSON.stringify(['fast:off', 'fast:on*']) && JSON.stringify(spd.says.slice(1, 3)) === JSON.stringify(['Standard', '✓Fast']) && !spd.cutLine, { m, spd });
await page.shot('session-options-fast-on-menu.png');
await page.key('Escape');
await afterMenu();
await untilStartStill();
from = s.posts.length;
await page.key('s');
await sleep(250);
sent = posts(from).filter((x) => x.type === 'start-session');
check('Start with Fast chosen names it in what the row showed (…/fast), which slk starts with only if it is still the thread\'s', sent.length === 1 && sent[0].shown === 'fable/high/auto/folder/on/fast' && targetAnd(sent[0], 'shown'), sent);

// A model Claude Code lists without fast mode offers none; the row says
// so when choosing it turned fast mode off.
await prestartOf('fast-went-off');
r = await row();
const note = await js("document.querySelector('#session .sp-says .sp-onote')?.textContent || ''");
await page.key('m');
ls = await lists();
m = await menu();
spd = await speed();
check('a model without fast mode (Opus 5.6): the box\'s foot row says "Fast mode is off: Opus 5.6 has none." after the model that turned it off, the chip names no speed, and the picker keeps the speed\'s row with its switch drawn off (dim, no item of the menu, Standard chosen with the check) beside "This model has no fast mode.", as tall as the row of a model that has one',
  note === 'Fast mode is off: Opus 5.6 has none.' && r[1] === 'Opus 5.6 High' && JSON.stringify(ls.labels) === JSON.stringify(['Model', 'Effort', 'Speed']) && ls.foot && JSON.stringify(spd.says) === JSON.stringify(['Speed', '✓Standard', 'Fast', 'This model has no fast mode.']) && spd.one && JSON.stringify(spd.off) === JSON.stringify(['no item true dim default', 'no item true dim default']) && !spd.cutLine && spd.height === fastRowHeight && !m.items.some((i) => i.startsWith('fast:')), { note, r, ls, spd, fastRowHeight });
await page.shot('session-options-fast-went-off.png');
await page.key('Escape');
await afterMenu();

// A part that draws a speed the page does not offer gets nothing sent.
await prestartOf('fast-off', fx('fast-off', 'session').replace('data-option="fast" data-value="on"', 'data-option="fast" data-value="on --dangerously-skip-permissions"'));
await page.key('m');
await page.key('ArrowRight');
await page.key('ArrowRight');
await page.key('j');
await untilItemStill();
from = s.posts.length;
const at3 = await js("document.querySelector('.sp-menu .sp-oi.at')?.dataset.value");
await page.key('Enter');
await sleep(250);
check('a part that draws a speed with a flag in it gets nothing sent', at3 === 'on --dangerously-skip-permissions' && !posts(from).length, { at3, sent: posts(from) });
await page.key('Escape');
await afterMenu();
state.session = null;

// While a session runs the speed is set: the chip says what claude said
// of it, and the picker says it in the speed's row, in words that cannot
// be chosen, with "set at start" after them. A session at standard speed
// on a model with fast mode says Standard there, and nothing on its
// chip.
// speedRow is the open menu's Speed list of a running session: its row's
// name and words, whether it has the bolt, and that it is no item.
const speedRow = () => js(`(() => { const c = [...document.querySelectorAll('.sp-menu .sp-mc')].find((x) => x.querySelector('.sp-ml')?.textContent === 'Speed'); const r = c?.querySelector('.sp-oset'); if (!r) return null;
  return { name: r.querySelector('.sp-oil').textContent, says: r.querySelector('.sp-fix')?.textContent || '', why: r.querySelector('.sp-oin')?.textContent || '', bolt: !!r.querySelector('.sp-ois svg')?.getClientRects().length, items: c.querySelectorAll('.sp-oi').length, rows: c.querySelectorAll('.sp-oset').length }; })()`);
if (await panelShows()) await page.asReader(`(slk.session.toggle(${JSON.stringify(OPEN)}), true)`);
// A value that needs a word has it in a quiet line under it. The picker
// opens with the keyboard on the session's model.
for (const [fixtureName, word, why = ''] of [['fast-running', 'Fast'], ['fast-paused', 'Fast paused'], ['fast-unavailable', 'Fast unavailable', 'Claude Code did not turn it on.'], ['fast-pending', 'Fast pending', 'Claude Code has not confirmed it yet.'], ['fast-standard', '']]) {
  await show(fixtureName);
  await page.endHold();
  await intoPanel();
  r = await row();
  fb = await fastBtn();
  await page.shot(`session-options-${fixtureName}.png`);
  await page.key('m');
  ls = await lists();
  const sp = await speedRow();
  const opens = await js("(() => { const i = document.querySelector('.sp-menu .sp-oi.at'); return i ? i.dataset.option + ':' + i.dataset.value + (i.getAttribute('aria-checked') === 'true' ? '*' : '') : ''; })()");
  await page.shot(`session-options-${fixtureName}-menu.png`);
  await page.key('ArrowRight');
  await page.key('ArrowRight');
  const stays = await js("document.querySelector('.sp-menu .sp-oi.at')?.dataset.option || ''");
  const keys = (await line()).map((x) => `${x.keys} ${x.word}`);
  check(`a running session whose claude says "${word || 'Standard'}": the chip says Fable 5.2 High${word ? ' ' + word + ', with the bolt' : ' and names no speed'}, and its picker's speed row says ${word || 'Standard'} · set at start, ${why ? `with "${why}" under it, ` : ''}which the keyboard does not reach (it opens on the model, Fable 5.2; → → stays on the effort, and the key line says Model or effort)`,
    r[0] === `Fable 5.2 High${word ? ' ' + word : ''}` && (word ? fb?.text === word && fb.bolt : !fb) && JSON.stringify(ls.labels) === JSON.stringify(['Model', 'Effort', 'Speed']) && ls.foot
    && sp?.name === (word || 'Standard') && sp.says === 'set at start' && sp.why === why && sp.bolt === !!word && sp.items === 0 && sp.rows === 1 && opens === 'model:default*' && stays === 'effort' && keys.includes('← → Model or effort'), { r, fb, ls, sp, opens, stays, keys });
  await page.key('Escape');
  await afterMenu();
}

// ---------- Each state of the model's control, at 1440, 1200 and 760 ----------
// Before a start, with fast mode on, on a model without it, with no list
// from Claude Code, while a session runs, and with Claude Code's own
// default chosen: the chip reads the same at each width, and its picker
// has its three parts in every state, the first two side by side and the
// speed's row under them, whole inside the window, at one width. → goes
// from the model to the effort, and on to the speed where it is offered.
const whole = () => js(`(() => { const m = document.querySelector('.sp-menu').getBoundingClientRect(); return m.left >= 0 && m.right <= innerWidth && m.top >= 0 && m.bottom <= innerHeight
  && [...document.querySelectorAll('.sp-menu .sp-oi .sp-oil')].every((i) => i.scrollWidth <= i.clientWidth + 1); })()`);
const atList = () => js("document.querySelector('.sp-menu .sp-oi.at')?.dataset.option || ''");
const sizes = {};
for (const w of [1440, 1200, 760]) {
  await page.size(w, 900);
  sizes[w] = [];
  // walk is the lists → goes through: a running session's speed and a
  // model's lack of one are said, not offered.
  for (const [n, state_, runs, button, listed, walk = listed] of [
    ['1-before-start', 'fast-off', false, 'Fable 5.2 High', ['Model', 'Effort', 'Speed']],
    ['2-fast-on', 'fast-on', false, 'Fable 5.2 High Fast', ['Model', 'Effort', 'Speed']],
    ['3-model-without-fast', 'fast-went-off', false, 'Opus 5.6 High', ['Model', 'Effort', 'Speed'], ['Model', 'Effort']],
    ['4-no-known-version', 'unnamed', false, 'Opus High', ['Model', 'Effort', 'Speed'], ['Model', 'Effort']],
    ['5-running', 'named', true, 'Opus 5.6 High', ['Model', 'Effort', 'Speed'], ['Model', 'Effort']],
    ['6-running-fast', 'fast-running', true, 'Fable 5.2 High Fast', ['Model', 'Effort', 'Speed'], ['Model', 'Effort']],
    ['7-default-model', 'default-model', false, 'Fable 5.2 High', ['Model', 'Effort', 'Speed']],
  ]) {
    if (runs) {
      // The panel of a thread with no session yet is put away first: a
      // session's own panel then shows as it starts.
      if (await js(`!!${startBtn}`)) await page.asReader(`(slk.session.toggle(${JSON.stringify(OPEN)}), true)`);
      await show(state_);
      await page.endHold();
      await intoPanel();
    } else await prestartOf(state_);
    const btn = await js(`[...document.querySelector('#session .sp-opt[data-option="model"]').childNodes].map((n) => n.textContent.trim()).filter(Boolean).join(' ')`);
    await page.shot(`model-control-${w}-${n}-closed.png`);
    await page.key('m');
    ls = await lists();
    const at = [await atList()];
    const fit = [await whole()];
    sizes[w].push(Math.round(await js("document.querySelector('.sp-menu').getBoundingClientRect().width")));
    await page.shot(`model-control-${w}-${n}-menu.png`);
    for (const o of walk.slice(1)) {
      await page.key('ArrowRight');
      at.push(await atList());
      fit.push(await whole());
      if (n === '1-before-start') await page.shot(`model-control-${w}-${n}-menu-on-${o.toLowerCase()}.png`);
    }
    check(`${w}, ${n}: the chip reads "${button}", and its picker has ${listed.join(', ')}, whole inside the window, → going through ${walk.join(', ')} in that order`,
      btn === button && JSON.stringify(ls.labels) === JSON.stringify(listed) && ls.beside && ls.foot && fit.every(Boolean)
      && JSON.stringify(at) === JSON.stringify(walk.map((o) => ({ Model: 'model', Effort: 'effort', Speed: 'fast' })[o])), { btn, ls, at, fit });
    await page.key('Escape');
    await afterMenu();
  }
  check(`${w}: the model's picker is one width in all seven states`, new Set(sizes[w]).size === 1, sizes[w]);
}
await page.size(1440, 900);
state.session = null;

// ---------- The menus in a short window ----------
// Under 1100 px the panel is under the thread, and a short window leaves
// it little height (the Bypass permissions section above). m and p open
// their menus whole there, over their chip: the model's picker, and the
// mode's, with Bypass permissions last.
for (const [w, h] of [[960, 520], [760, 600]]) {
  await page.size(w, h);
  await prestartOf('fast-on');
  await page.key('m');
  ls = await lists();
  const modelFits = await whole();
  await page.shot(`session-short-model-menu-${w}x${h}.png`);
  await page.key('Escape');
  await afterMenu();
  await page.key('p');
  m = await menu();
  const modeFits = await whole();
  await page.shot(`session-short-mode-menu-${w}x${h}.png`);
  await page.key('Escape');
  await afterMenu();
  check(`${w}x${h}: m opens the model's picker with its three parts and p the mode menu with Bypass permissions last, each whole inside the window`,
    JSON.stringify(ls.labels) === JSON.stringify(['Model', 'Effort', 'Speed']) && modelFits && m.open && m.items.at(-1) === 'bypassPermissions' && modeFits, { ls, modelFits, m, modeFits });
}
// A window with less room over the chip than the model's picker has
// rows: the picker still ends 6 px above its chip, starts 4 px under the
// thread's header, and a list of it scrolls inside it (session-chips has
// which, and what says so); the keyboard's row comes into view as it
// moves.
await page.size(960, 380);
await prestartOf('fast-on');
await page.key('m');
const inMenu = () => js(`(() => { const m = document.querySelector('.sp-menu'), r = m.getBoundingClientRect(), b = document.querySelector('#session .sp-opt[aria-expanded="true"]').getBoundingClientRect(), at = m.querySelector('.sp-oi.at')?.getBoundingClientRect();
  return { top: Math.round(r.top - document.getElementById('head').getBoundingClientRect().bottom), aboveButton: Math.abs(b.top - r.bottom - 6) <= 0.5, scrolls: [...m.querySelectorAll('.sp-mc')].some((l) => l.scrollHeight > l.clientHeight + 1), at: m.querySelector('.sp-oi.at')?.dataset.option || '', atInView: !!at && at.top >= r.top - 0.5 && at.bottom <= r.bottom + 0.5 }; })()`);
const scrolled = [await inMenu()];
await page.key('ArrowRight');
await page.key('ArrowRight');
await page.key('j');
scrolled.push(await inMenu());
check('960x380: the model\'s picker, taller than the room over its chip, ends 6 px above it, starts 4 px under the thread\'s header, and a list of it scrolls inside it; its chosen model shows as it opens, and the speed\'s row once the keyboard is on it',
  scrolled.every((x) => x.top === 4 && x.aboveButton && x.scrolls && x.atInView) && scrolled[0].at === 'model' && scrolled[1].at === 'fast', scrolled);
await page.key('Escape');
await afterMenu();
await page.size(1440, 900);

// ---------- Each menu over each card ----------
// Each menu of the panel (a running session's Where and Chrome have
// none), over each kind of card, at four sizes: a popover 6 px over its
// chip, inside the window and the panel, under the thread's header.
const badly = [];
// cutsButtons: the card's buttons the open menu lies over, in part or
// whole. Where's and Chrome's menus are short: in a window of the usual
// height they lie clear of the card's buttons (a menu's edge through
// "Start a new session" reads as a broken button).
const cutsButtons = () => js(`(() => { const m = document.querySelector('.sp-menu').getBoundingClientRect(); return [...document.querySelectorAll('#session .sp-cardslot button')].filter((b) => b.getClientRects().length).map((b) => [b.textContent, b.getBoundingClientRect()]).filter(([, b]) => b.left < m.right && m.left < b.right && b.top < m.bottom && m.top < b.bottom).map(([t]) => t); })()`);
const cutButtons = [];
let small = 0;
let overCard = 0;
for (const [w, h] of [[1440, 900], [1200, 900], [760, 900], [960, 520]]) {
  await page.size(w, h);
  for (const st of ['prestart', 'stopped', 'bypass-stored', 'crashed', 'asks']) {
    if (st === 'prestart') await prestartOf(st);
    else {
      await show(st);
      await page.endHold();
      await intoPanel();
    }
    for (const k of st === 'asks' ? ['m', 'p'] : ['m', 'p', 'W', 'b']) {
      await page.key(k);
      if (!(await menu()).open) continue;
      overCard++;
      const l = [...await lies(), ...((await hintUnder()) ? ['the box under it shows its hint'] : [])];
      if (l.length) badly.push(`${st} ${w}x${h} ${k}: ${l.join(', ')}`);
      if (h > 560 && 'Wb'.includes(k)) {
        small++;
        const cut = await cutsButtons();
        if (cut.length) cutButtons.push(`${st} ${w}x${h} ${k}: over ${cut.join(', ')}`);
      }
      heads.push({ what: `${st} ${w}x${h} ${k}`, at: await headAt(), short: h <= 560 });
      await page.key('Escape');
      await afterMenu();
    }
  }
}
check(`each of the panel's menus (m, p, W, b), over a card that says no session yet, a stopped one, one that ran in Bypass permissions, a crashed one and an ask, at 1440, 1200, 760 and 960x520 (${overCard} menus): each is 6 px over its chip, inside the window and the panel, under the thread's header, and the box under it shows no hint`,
  overCard === 72 && !badly.length, { overCard, badly });
check(`Where's and Chrome's menus over each of those cards at 1440, 1200 and 760 (${small} menus) lie clear of the card's buttons: no menu's edge runs through Start`, small === 24 && !cutButtons.length, { small, cutButtons });
await page.endHold();
await page.size(1440, 900);

// ---------- The menu goes with the panel ----------
await show('following');
await intoPanel();
await page.key('m');
const wasOpen = (await menu()).open;
// slk draws the part for another thread: the panel goes, and its menu.
state.session = fx('following', 'session').replace(`data-thread="${OPEN}"`, `data-thread="${CH}/1.000999"`);
s.push('session');
await until(async () => !(await menu()).open);
check('slk drawing the part for another thread takes the panel away, and the open menu with it', wasOpen && !(await menu()).open, await menu());

// ---------- Every picture of an open menu ----------
check(`in the ${cutSeen.length} pictures taken with a menu open, the menu is 6 px over its own chip, inside the window and the panel, under the thread's header, and the box under it shows no hint`,
  cutSeen.length > 40 && cutSeen.every((x) => !x.lies.length && !x.hint), cutSeen.filter((x) => x.lies.length || x.hint).map((x) => [x.name, ...x.lies, x.hint]));
// A menu's first row (its heading; the first item of Where's and
// Chrome's, which have none) starts at one place under its top edge,
// whichever menu it is and whatever lies under it.
const headsOf = (short) => [...new Set(heads.filter((x) => x.short === short).map((x) => x.at))];
const usual = (short) => { const all = heads.filter((x) => x.short === short).map((x) => x.at); return all.sort((a, b) => all.filter((x) => x === b).length - all.filter((x) => x === a).length)[0]; };
check(`in those ${cutSeen.length} pictures and the ${overCard} menus over a card, every menu's first row starts at one place under the menu's top edge (${usual(false)} px; ${usual(true)} px in a window up to 560 px tall)`,
  heads.length === cutSeen.length + overCard && headsOf(false).length === 1 && headsOf(true).length === 1, heads.filter((x) => x.at !== usual(x.short)).map((x) => `${x.what}: ${x.at}`));

done();
