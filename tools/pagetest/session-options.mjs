// The Claude Code panel's options (session.js, sessionoptions.go;
// docs/fork.md, "The session's options"), in the t3 look at 1440 px, as
// T3 Code's composer has its own: in the box's foot row a chip for the
// model with its effort and, while the permission mode is not the one a
// session starts in with no choice of his, one for the mode, before the
// model's; each its value alone (its noun and its key are in its title
// and its aria-label), with
// "Next session" at the row's left beside a stopped session slk cannot
// continue (the row of one it can is the session's own); under the
// box the folder, then where it runs and Chrome, in plain words while a
// session runs ("set at start" said once, after Where). The model's
// picker lists the models and the efforts side by side, as T3 Code's
// model picker: ← and → move between them, a model chosen keeps the
// picker open on its effort. Its foot row is the speed: Standard or Fast
// (which says its price) for a model Claude Code lists with fast mode,
// "This model has no fast mode." for one without, what a running session
// runs at; with Fast chosen the chip says Fast with a bolt and Start
// names it. The thread's choice has a check at its row's end.
// The mode is in the model's picker too, as T3 Code's picker has its
// permissions: a button at the right end of the picker's foot says it
// and shows its list over itself, one row of shapes, a mode each, with
// the name and the line of the shape the keyboard or the pointer is on
// under the row; the session's mode has the check and the fill of the
// speed's switch's chosen part. p, the
// mode's chip and → past the picker's last list show the list; ← and →
// move in it, Enter chooses, Esc leaves it, and no other key does
// anything there.
// m, p, W and b in the panel open each option's menu, a layer (e and
// w, the sidebar's settle and snooze, open none and do nothing there),
// that takes the cursor; j, k, Enter, a click and Esc work in it. A
// choice acts only on an item that has held still, so a key as the menu
// opens or as slk draws it again changed chooses nothing; a key typed in
// the box opens nothing; a key in a menu answers no ask; a name the page
// does not offer (dontAsk) is never sent. Bypass permissions is the last
// mode, offered while no session runs, with the warning triangle
// wherever it is named, and always with its chip: chosen, the panel says
// what it means once, where
// the reader acts, and a start names it; a stopped session that ran in
// it, which his message continues, shows it in its own row, and the new
// session he may start in its place (a row of the list of actions) shows
// the thread's own mode. The box, the foot and the card's buttons stay on screen in a short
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
const state = { name: 'following', session: null, outcomes: [], refuseRead: '', refuseStart: '', then: 'prestart', started: [] };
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
    // slk refuses a start, in words. One it takes is on its way until slk
    // says so and draws again (took, below).
    if (b.type === 'start-session' && state.refuseStart) {
      state.outcomes.push([b.id, 'refused', state.refuseStart]);
      s.push('outcomes');
    } else if (b.type === 'start-session' || b.type === 'continue-session' || (b.type === 'send-to-session' && 'shown' in b)) state.started.push(b.id); // a continue, and a message that resumes, start the session again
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
// took is slk saying it took each start and each continue the page sent:
// the page holds one as on its way (the panel says Starting, or
// Continuing) until slk says that and draws again, as the draw of the
// session it started does.
const took = () => {
  for (const id of state.started.splice(0)) state.outcomes.push([id, 'done', '']);
};
const show = async (name, session = null) => {
  state.name = name;
  state.session = session;
  took();
  s.push('outcomes', 'head', 'thread', 'box', 'pinned', 'thread-state', 'session');
  const ok = await until(() => js(`(document.querySelector('#thread > .msgs')?.dataset.thread ?? '') === ${JSON.stringify(OPEN)} && !!document.querySelector('#session .sp-opts')`));
  await sleep(250);
  return ok;
};
const intoPanel = async () => {
  await page.asReader('(slk.session.leave(), slk.pinnedList.leave(), slk.list.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)');
  await page.key('l');
};
const posts = (from) => s.posts.slice(from).filter((p) => /session/.test(p.type));
// nowFor is whose options the row of the part slk serves now holds, as
// the part says it (data-for: a session's start, or "new"): a choice on
// that row names it back, and slk keeps the choice for that panel alone.
const nowFor = () => /^<div class="sp"[^>]* data-for="([^"]*)"/.exec(parts.session())?.[1];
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
// menu is the open menu: its option, the items it shows with the checked
// one marked and the keyboard's (the mode's shapes are hidden rows of
// the model's picker until its list shows), whether it is the top layer
// and has the cursor.
const menu = () => js(`(() => { const m = document.querySelector('.sp-menu'); return { open: !m.hidden && !!m.getClientRects().length, top: slk.top()?.name || '', cursor: document.activeElement === m || m.contains(document.activeElement),
  label: m.querySelector('.sp-ml')?.textContent || '', items: [...m.querySelectorAll('.sp-oi:not([hidden])')].map((i) => (i.dataset.option === m.querySelector('.sp-oi').dataset.option ? '' : i.dataset.option + ':') + i.dataset.value + (i.getAttribute('aria-checked') === 'true' ? '*' : '') + (i.classList.contains('at') ? '<' : '')) }; })()`);
// modes is the mode's list in the model's picker: whether the picker is
// open and the list shows, its shapes in order with the session's mode
// marked (*) and the keyboard's (<), the name and the line it says under
// them, what the foot's button says, by its words and to a screen
// reader, and whether the button says the list shows.
const modes = () => js(`(() => { const m = document.querySelector('.sp-menu'), l = m.querySelector('.sp-modes'), b = m.querySelector('.sp-mode'), shows = (e) => !!e && !e.hidden && e.getClientRects().length > 0;
  return { open: shows(m), shows: shows(l), top: slk.top()?.name || '', cursor: document.activeElement === m || m.contains(document.activeElement),
    items: shows(l) ? [...l.querySelectorAll('.sp-oi')].filter(shows).map((i) => i.dataset.value + (i.getAttribute('aria-checked') === 'true' ? '*' : '') + (i.classList.contains('at') ? '<' : '')) : [],
    says: shows(l) ? [l.querySelector('.sp-msay [data-on] b')?.textContent ?? '', [...(l.querySelector('.sp-msay [data-on]')?.childNodes || [])].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('')] : null,
    button: shows(b) ? b.textContent.trim() : null, label: b?.getAttribute('aria-label') ?? null, expanded: b?.getAttribute('aria-expanded') ?? null }; })()`);
// MODES is every mode in the list's order, with the marks at names
// (MODES({ auto: '*<' })); RUNNING is those a running session may change to.
const MODES = (at = {}, all = ['default', 'acceptEdits', 'plan', 'auto', 'bypassPermissions']) => all.map((n) => n + (at[n] || ''));
const RUNNING = ['default', 'acceptEdits', 'plan', 'auto'];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// modeChip is the mode's chip as the box shows it: its words, or null
// while the mode is the one a session starts in with no choice of his,
// which has no chip. modeIs is the mode slk's part names, shown or not.
const modeChip = () => js(`(() => { const c = document.querySelector('#session .sp-opt[data-option="mode"]'); return c?.getClientRects().length ? c.querySelector('b').textContent : null; })()`);
const modeIs = () => js(`document.querySelector('#session .sp-opt[data-option="mode"] b')?.textContent ?? null`);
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
check('a stopped session: the box\'s foot row says Next session and its chips show the thread\'s choice (Opus 5.6, High); the mode is the one a session starts in with no choice of his (Auto), which has no chip',
  JSON.stringify(r) === JSON.stringify(['Next session', 'Opus 5.6 High', 'Where In the folder', 'Chrome On']), r);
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
// In a menu of one list l is any other key: it closes the menu.
await page.key('l');
const oneList = !(await menu()).open;
await afterMenu();
await page.key('W');
check('in a menu of one list (Where) l is any other key: it closes the menu', oneList && (await menu()).open, await menu());
await untilItemStill();
await page.key('j');
await page.key('Enter');
await afterMenu();
await sleep(250);
let sent = posts(from);
check('j then Enter sends set-session-option where worktree: a name, never a path', sent.length === 1 && sent[0].option === 'where' && sent[0].value === 'worktree' && targetAnd(sent[0], 'option', 'value', 'for') && sent[0].for === nowFor(), sent);

// A session that runs in a worktree: the row names it, fixed.
await show('worktree');
await intoPanel();
r = await row();
const foot = await js("document.querySelector('#session .sp-foot')?.textContent.trim()");
check('a session in a worktree: the words under the box say Where Worktree slack-<channel>-<ts>, and the foot names its folder',
  r.some((x) => /^Where Worktree slack-[a-z0-9]+-[0-9]+$/.test(x)) && setOnce(await setAt()) && foot.includes('/.claude/worktrees/slack-'), { r, foot });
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
check('the chips at rest: Opus 5.6 High, Where In the folder, Chrome Off; the mode, Auto, is the one a session starts in with no choice of his and has no chip', JSON.stringify(r) === JSON.stringify(['Opus 5.6 High', 'Where In the folder', 'Chrome Off']), r);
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
  sent.length === 1 && sent[0].type === 'set-session-option' && sent[0].option === 'model' && sent[0].value === 'sonnet' && targetAnd(sent[0], 'option', 'value', 'for') && sent[0].for === nowFor()
  && m.open && JSON.stringify(m.items.slice(4)) === JSON.stringify(EFFORTS({ high: '*<' })), { sent, m });
// slk draws the row with the model the reader chose: the keyboard's
// item (the effort) is as it was.
const chosen = (html, option, from_, to) => html.replace(`data-option="${option}" data-value="${from_}" aria-checked="true"`, `data-option="${option}" data-value="${from_}" aria-checked="false"`)
  .replace(`data-option="${option}" data-value="${to}" aria-checked="false"`, `data-option="${option}" data-value="${to}" aria-checked="true"`);
state.session = chosen(fx('stopped', 'session'), 'model', 'opus', 'sonnet');
s.push('session');
await until(() => js("!!document.querySelector('.sp-menu .sp-oi[data-option=\"model\"][data-value=\"sonnet\"][aria-checked=\"true\"]')"));
await sleep(150);
m = await menu();
check('slk drawing the model he chose as chosen: the menu stays, the keyboard on the effort', m.open && m.items[0] === 'opus' && m.items[1] === 'sonnet*' && m.items[6] === 'effort:high*<', m);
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
check('Enter on an effort sends set-session-option effort and closes the menu', sent.length === 1 && sent[0].option === 'effort' && sent[0].value === 'max' && targetAnd(sent[0], 'option', 'value', 'for') && sent[0].for === nowFor() && !(await menu()).open, sent);
state.session = null;
s.push('session');
await sleep(250);

// ---------- ← and →, e, and Esc ----------
await page.key('m');
await page.key('ArrowRight');
m = await menu();
const right = m.items.indexOf('effort:high*<') === 6 && m.items[0] === 'opus*';
// → past the last list shows the mode's list, the keyboard on the
// session's mode; Esc there hides it and goes back to the last list.
await page.key('ArrowRight');
let md = await modes();
const past = md.shows && same(md.items, MODES({ auto: '*<' }, RUNNING)) && md.expanded === 'true';
await page.key('Escape');
md = await modes();
m = await menu();
const back = md.open && !md.shows && md.expanded === 'false' && m.items[6] === 'effort:high*<';
await page.key('h');
m = await menu();
const left = m.items[0] === 'opus*<' && m.items[6] === 'effort:high*';
await page.key('l');
await untilItemStill();
from = s.posts.length;
await page.key('Enter');
await afterMenu();
check('→ (or l) takes the keyboard to the effort\'s choice and ← (or h) back to the model\'s; a → past the last list shows the mode\'s list with the keyboard on the session\'s mode, and Esc there hides it and puts the keyboard back on the effort; Enter on the choice the thread has sends nothing and closes',
  right && past && back && left && !posts(from).length && !(await menu()).open, { right, past, back, left, m, md, sent: posts(from) });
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
md = await modes();
check('p on a running session opens the model\'s picker with the mode\'s list shown over its foot and the keyboard on the session\'s mode: Ask first, Accept edits, Plan, Auto, and no Bypass permissions, which is set only when a session starts',
  md.open && md.top === 'session-option' && md.cursor && md.shows && md.expanded === 'true' && same(md.items, MODES({ auto: '*<' }, RUNNING)), md);
await page.shot('session-options-mode-menu.png');
// shapes is the mode's row as the reader has it: for each shape its
// title, its label and its description, whether its shape is drawn, how
// wide its name is drawn beside the shape (0: the shape alone), the mark
// beside its shape (a check on the session's mode, drawn by the page: no
// word says "chosen") and whether it stands before the shape, as on the
// speed's switch, whether the part has a ring, and its box.
const shapes = () => js(`[...document.querySelectorAll('.sp-menu .sp-modes .sp-oi')].filter((i) => i.getClientRects().length).map((i) => { const r = i.getBoundingClientRect(), a = getComputedStyle(i, '::after'), b = getComputedStyle(i, '::before'), s = i.querySelector('.sp-ois'), shown = (p) => p.display !== 'none' && p.content.replace(/"/g, '') === '✓';
  return { value: i.dataset.value, title: i.title, label: i.getAttribute('aria-label'), line: i.getAttribute('aria-description'), shape: !!s.querySelector('svg')?.getClientRects().length,
    name: Math.round(i.querySelector('.sp-oil').getBoundingClientRect().width - s.getBoundingClientRect().width), mark: shown(a) || shown(b) ? '✓' : '', before: shown(b), ring: getComputedStyle(i).boxShadow !== 'none',
    box: [r.left, r.top, r.width, r.height].map((x) => Math.round(10 * x) / 10) }; })`);
const MODE_LINES = ['Asks before each edit and command.', 'Edits without asking. Asks before commands.', 'Reads and plans. Changes nothing.', "Claude Code's check decides when to ask."];
let sh = await shapes();
check('the mode\'s list is one row of shapes, a mode each, with no word in it: a shape says its mode\'s name in its title and its aria-label and what the mode does in its description',
  same(sh.map((x) => x.title), ['Ask first', 'Accept edits', 'Plan', 'Auto']) && sh.every((x) => x.label === x.title && x.shape && x.name === 0) && same(sh.map((x) => x.line), MODE_LINES)
  && new Set(sh.map((x) => x.box[1])).size === 1 && new Set(sh.map((x) => x.box[3])).size === 1, sh);
check('the session\'s mode (Auto) is marked as the speed\'s switch marks its part, by a check before its shape and no colour, with no ring; no other part has the check',
  same(sh.map((x) => x.mark), ['', '', '', '✓']) && sh[3].before && sh.every((x) => !x.ring), sh);
check('under the row the list says the name and the line of the shape the keyboard is on: Auto as it opens', same(md.says, ['Auto', MODE_LINES[3]]), md.says);
// ← and → (h and l, k and j) move among the shapes and stay at the
// row's ends; the words under the row follow, and no shape moves.
await page.key('l');
await page.key('ArrowRight');
const atEnd = (await modes()).items;
await page.key('ArrowLeft');
md = await modes();
const onPlan = { items: md.items, says: md.says, boxes: same((await shapes()).map((x) => x.box), sh.map((x) => x.box)) };
await page.key('h');
await page.key('k');
await page.key('k');
const atStart = (await modes()).items;
await page.key('j');
const onEdits = (await modes()).items;
check('→ (or l, or j) goes to the next shape and stays on the last, ← (or h, or k) to the one before and stays on the first; the words under the row are those of the shape the keyboard is on (Plan), and no shape moves as they change',
  same(atEnd, MODES({ auto: '*<' }, RUNNING)) && same(onPlan.items, MODES({ plan: '<', auto: '*' }, RUNNING)) && same(onPlan.says, ['Plan', MODE_LINES[2]]) && onPlan.boxes
  && same(atStart, MODES({ default: '<', auto: '*' }, RUNNING)) && same(onEdits, MODES({ acceptEdits: '<', auto: '*' }, RUNNING)), { atEnd, onPlan, atStart, onEdits });
// A number, / and a letter are no key of the row: nothing is chosen,
// the list stays and the keyboard is where it was.
for (const k of ['1', '2', '3', '4', '5', '/', 'y', 'p']) await page.key(k);
md = await modes();
check('1 to 5, / and a letter in the mode\'s row do nothing: the list stays with the keyboard on its shape, the search field does not take the cursor, and nothing is sent',
  md.shows && same(md.items, MODES({ acceptEdits: '<', auto: '*' }, RUNNING)) && !posts(from).length && !(await js("!!document.activeElement?.closest?.('.lfilter')")), { md, sent: posts(from) });
// The pointer on a shape puts the keyboard there, as on a row of any
// list, and the words under the row are that shape's.
const cell = await js("(() => { const r = document.querySelector('.sp-menu .sp-oi[data-option=\"mode\"][data-value=\"plan\"]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()");
await page.mouse(cell[0] - 3, cell[1]);
await page.mouse(...cell);
md = await modes();
check('the pointer on a shape (Plan) puts the keyboard there, and the list says its name and its line', same(md.items, MODES({ plan: '<', auto: '*' }, RUNNING)) && same(md.says, ['Plan', MODE_LINES[2]]), md);
await page.mouse(2, 2);
// footAt is the picker's foot as it lies: the mode's button at its
// right end, and the list over it.
const footAt = () => js(`(() => { const m = document.querySelector('.sp-menu'), b = m.querySelector('.sp-mode'), l = m.querySelector('.sp-modes'); if (!b || !l) return { list: null }; const br = b.getBoundingClientRect(), fr = b.parentElement.getBoundingClientRect(), mr = m.getBoundingClientRect(), lr = l.getBoundingClientRect(), n = (x) => Math.round(10 * x) / 10;
  return { says: b.textContent.trim(), label: b.getAttribute('aria-label'), popup: b.getAttribute('aria-haspopup'), shape: !!b.querySelector('.sp-ois svg')?.getClientRects().length, chevron: !!b.querySelector(':scope > svg.i')?.getClientRects().length,
    amber: (() => { const probe = document.createElement('span'); probe.style.color = 'var(--pn-amber)'; document.body.append(probe); const a = getComputedStyle(probe).color; probe.remove(); return getComputedStyle(b.querySelector('.sp-ois')).color === a; })(),
    atEnd: n(fr.right - br.right), inFoot: br.top >= fr.top && br.bottom <= fr.bottom, atFoot: n(mr.bottom - fr.bottom),
    list: l.hidden ? null : { right: n(br.right - lr.right), over: n(br.top - lr.bottom), width: n(lr.width), left: n(lr.left - fr.left), inside: lr.left >= mr.left && lr.top >= mr.top && lr.right <= mr.right && lr.bottom <= mr.bottom } }; })()`);
let ft = await footAt();
check('the picker\'s foot has the mode\'s button at its right end: its shape, its name (Auto) and a chevron, "Mode: Auto" to a screen reader; the list shows over the button, their right edges in line, 288 px wide, whole inside the picker',
  ft.says === 'Auto' && ft.label === 'Mode: Auto' && ft.popup === 'menu' && ft.shape && ft.chevron && ft.atEnd === 12 && ft.inFoot && !!ft.list && ft.list.right === 0 && ft.list.over >= 4 && ft.list.over <= 12 && ft.list.width === 288 && ft.list.inside, ft);
await untilItemStill();
await page.click('.sp-menu .sp-oi[data-option="mode"][data-value="acceptEdits"]');
await afterMenu();
await sleep(250);
sent = posts(from);
check('a click on the shape of Accept edits sends set-session-option mode acceptEdits and closes the picker', sent.length === 1 && sent[0].option === 'mode' && sent[0].value === 'acceptEdits' && targetAnd(sent[0], 'option', 'value', 'for') && sent[0].for === nowFor() && !(await menu()).open, sent);

// ---------- The mode's list that just showed takes no Enter and no click ----------
// The mode is the option that widens what a session may do, so each way
// the list comes to show is held to the still time: p (the picker opens
// with it), → from the picker's last list, and the foot's button. The
// keyboard goes to Plan, which is not the session's mode, inside the
// still time (a move is no choice), and Enter or a click follows.
const listShows = () => page.whenTrue("document.querySelector('.sp-menu .sp-modes')?.hidden === false");
const toPlan = async () => page.key((await js("document.querySelector('.sp-menu .sp-oi.at')?.dataset.value")) === 'auto' ? 'h' : 'l', { unseen: true });
const listHeld = async () => ({ sent: posts(from), says: await toasts(), at: await js("document.querySelector('.sp-menu .sp-oi.at')?.dataset.value"), shows: (await modes()).shows });
const heldBack = (x, word) => !x.sent.length && x.says.includes(word) && x.at === 'plan' && x.shows;
from = s.posts.length;
let listAt = listShows();
await page.key('p');
await toPlan();
await page.key('Enter', { unseen: true, at: after(await listAt, 200) });
await sleep(150);
let held = await listHeld();
check('Enter 200 ms after p opened the picker with the mode\'s list, the keyboard moved to Plan, chooses nothing and says the menu just opened; the list stays', heldBack(held, 'The menu just opened or changed'), held);
await page.key('Escape');
await afterMenu();
await page.key('m');
await untilItemStill();
listAt = listShows();
for (let i = 0; i < 4 && !(await modes()).shows; i++) await page.key('ArrowRight', { unseen: true });
await toPlan();
await page.key('Enter', { unseen: true, at: after(await listAt, 200) });
await sleep(150);
held = await listHeld();
check('Enter 200 ms after → showed the mode\'s list in the open picker chooses nothing and says the menu just changed', heldBack(held, 'The menu just opened or changed'), held);
await page.key('Escape');
await page.key('Escape');
await afterMenu();
await page.key('m');
await untilItemStill();
listAt = listShows();
await page.click('.sp-menu .sp-mode');
const planAt = await js("(() => { const r = document.querySelector('.sp-menu .sp-oi[data-option=\"mode\"][data-value=\"plan\"]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()");
page.refusedPress('a click on a shape 100 ms after the foot\'s button showed the mode\'s list', { at: after(await listAt, 100) });
await page.mouse(...planAt, true);
await sleep(150);
held = await listHeld();
check('a click on Plan\'s shape 100 ms after the foot\'s button showed the list chooses nothing and says the page moved; the list stays', heldBack(held, 'The page moved. Click again.'), held);
await untilItemStill();
await page.click('.sp-menu .sp-oi[data-option="mode"][data-value="plan"]');
await afterMenu();
sent = posts(from);
check('once the list has rested the same click sends set-session-option mode plan, once, and closes the picker', sent.length === 1 && sent[0].option === 'mode' && sent[0].value === 'plan' && !(await menu()).open, sent);

// ---------- An item slk drew again changed is new: a key on it waits ----------
from = s.posts.length;
await page.key('p');
await untilItemStill();
const kept = await js("(() => { window.__it = document.querySelector('.sp-menu .sp-oi.at'); return !!window.__it; })()");
s.push('session');
await sleep(250);
const sameItem = await js("window.__it.isConnected && window.__it === document.querySelector('.sp-menu .sp-oi.at')");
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
  kept && sameItem && redrawn && !notice.length && !posts(from).length, { kept, sameItem, redrawn, notice, sent: posts(from) });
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
check('y with the mode\'s list open allows nothing, and the list stays, as with any letter in the model\'s picker', (await modes()).shows && !posts(from).length, posts(from));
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
// s (or the header's button) on a pinned thread with no session shows the
// panel as T3 Code shows a new thread: an empty transcript and the box,
// with the cursor in it. Nothing says that no session runs, and no
// control starts one with nothing typed but "Follow this thread", where
// a follow can start. It asks slk for the thread's options and shows
// them in the row. His first message starts the session: Enter sends
// start-session with his words as its text and the row it showed, once
// the row held still. An Enter as the row comes or changes, an Enter in
// an empty box, and hiding the panel start nothing, and keep his words.
const toThread = () => page.asReader('(slk.session.leave(), slk.pinnedList.leave(), slk.list.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)');
const BOX = "document.getElementById('session-box')";
const followBtn = "document.querySelector('#session [data-action=\"start-session\"][data-start=\"follow\"]')";
const rowDrawn = "!!document.querySelector('#session .sp-opt')";
const untilRowStill = () => until(() => js("(() => { const o = [...document.querySelectorAll('#session .sp-opt')]; return o.length > 0 && o.every((e) => slk.keyStill(e, performance.now())); })()"));
const untilFollowStill = () => until(() => js(`(() => { const b = ${followBtn}; return !!b && b.getClientRects().length > 0 && slk.keyStill(b, performance.now()); })()`));
const panelShows = () => js("!!document.getElementById('session').getClientRects().length");
const starts = (from) => posts(from).filter((p) => p.type === 'start-session');
// box is the box as it stands: its words, whether the cursor is in it,
// whether it takes any, and the words it shows while empty.
const box = () => js(`(() => { const f = ${BOX}; return { value: f.value, cursor: document.activeElement === f, disabled: f.disabled, says: f.title }; })()`);
// outOfBox takes the cursor out of the box, to the panel's keys (s puts
// it in the box before a session); prestartShows says the panel shows a
// thread before its first session: its head has no state word.
const outOfBox = async () => { if ((await box()).cursor) await page.key('Escape'); };
const prestartShows = () => js("!!document.getElementById('session').getClientRects().length && !document.querySelector('#session .sp-head .st')");
// typeKeys types text into what has the cursor, a key for each letter.
const typeKeys = async (text) => { for (const c of text) await page.key(c); };
// begin is his first message from the box, sent once the row held
// still: it starts the session with what the row shows.
const begin = async (text = 'Add a rain warning') => {
  await page.asReader(`(slk.cursor(${BOX}), true)`);
  await page.type(text);
  await untilRowStill();
  await page.key('Enter');
  await sleep(250);
};
// runRow runs the row of the list of actions that reads label.
const runRow = async (label) => {
  await page.key('k', { ctrl: true });
  if (!(await until(() => js("slk.top()?.name === 'palette' && document.activeElement?.matches('.palette-shade input')"), 1500))) return false;
  await page.type(label.toLowerCase());
  await until(() => js(`(() => { const r = [...document.querySelectorAll('.palette-shade .jump-row .nm')].map((n) => n.textContent); return r.length === 1 && r[0] === ${JSON.stringify(label)}; })()`), 2500);
  await page.key('Enter');
  return until(() => js("slk.top()?.name !== 'palette'"), 1500);
};
const untilSendStill = () => until(() => js("(() => { const b = document.querySelector('#session .sp-send'); return !!b && slk.keyStill(b, performance.now()); })()"));
// asNew shows the panel of a stopped session his message would continue
// as a new session's, by the row of the list of actions, which puts the
// cursor in the box.
const asNew = async () => {
  await runRow('Start a new session');
  await until(() => js("document.activeElement?.id === 'session-box' && document.querySelector('#session .sp-head .st')?.textContent.trim() === 'New session'"));
};
// fresh draws the thread with no session again, its options not read,
// the panel hidden, the box empty and the keys in the thread.
const fresh = async () => {
  await js(`(() => { const f = ${BOX}; f.value = ''; f.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  if (await panelShows()) {
    await page.asReader(`(slk.session.toggle(${JSON.stringify(OPEN)}), true)`);
  }
  await show('reading');
  await until(async () => !(await panelShows()));
  await toThread();
};
// A hidden panel is not drawn, so it keeps the row and the follow of the
// state it last showed: a row or a follow has come when it is on screen.
const onScreen = (el) => `(() => { const e = ${el}; return !!e && e.getClientRects().length > 0; })()`;
for (const w of [1440]) await page.size(w, 900);
await fresh();
let pre = { shows: await panelShows(), sent: posts(s.posts.length) };
check('a pinned thread with no session: no panel until he asks, and nothing is sent', !pre.shows, pre);
from = s.posts.length;
await page.key('s');
const atOnce = await box();
await until(() => js(rowDrawn));
pre = await js(`(() => { const p = document.getElementById('session'); const t = (sel) => p.querySelector(sel)?.textContent.replace(/\\s+/g, ' ').trim() || '';
  const send = p.querySelector('.sp-send');
  return { head: t('.sp-head'), talk: t('.sp-scroll'), card: t('.sp-cardslot'), keys: slk.session.active(), send: { starts: send.dataset.action === 'start-session', off: send.disabled || send.getAttribute('aria-disabled') === 'true' },
    starts: [...p.querySelectorAll('[data-action="start-session"]:not(.sp-send)')].filter((b) => b.getClientRects().length).map((b) => b.textContent.trim() + ' ' + (b.dataset.start || '')) }; })()`);
r = await row();
sent = posts(from);
let b0 = await box();
check('s on it shows the panel as a new thread, with the cursor in the box at once: the s itself is not typed, the box says "Tell it what to do on this computer", the head names Claude Code and no state of a session, the transcript is empty, and nothing says "No session yet" or "Next session"',
  atOnce.cursor && !atOnce.disabled && atOnce.value === '' && b0.cursor && b0.value === '' && b0.says === 'Tell it what to do on this computer' && pre.head === 'Claude Code' && pre.talk === '' && pre.keys
  && JSON.stringify(r) === JSON.stringify(['Opus 5.6 High', 'Where In the folder', 'Chrome On']), { atOnce, b0, pre, r });
check('the one control that starts a session with nothing typed is "Follow this thread", over the box (the box\'s Send starts one with his words, and takes no press while the box is empty); s asked slk for the options (the Target only) and started nothing',
  pre.card === 'Follow this thread' && JSON.stringify(pre.starts) === JSON.stringify(['Follow this thread follow']) && pre.send.starts && pre.send.off && sent.length === 1 && sent[0].type === 'read-session-options' && targetAnd(sent[0]), { pre, sent });
await page.shot('session-prestart-1440.png');

// His words about the panel, built to: s, then his letters, then Enter.
// The start shows as taken in Enter's own frame (taken is read with no
// wait after the key): the panel's head says Starting where Working will
// stand, with Working's turning arc in its blue, and so does the thread
// header's control, as the chip it is for a session; "Follow this thread"
// is gone, which would start a second session; and the box no longer
// asks for a first message: it says that it is starting and what Enter
// does then, its Send takes no press, and the key line names no Enter.
// words is what e shows, as the reader reads it.
const WORDS = `const words = (e) => { if (!e) return ''; const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), out = []; for (let n = w.nextNode(); n; n = w.nextNode()) { const pe = n.parentElement; if (n.textContent.trim() && pe.getClientRects().length && getComputedStyle(pe).visibility !== 'hidden') out.push(n.textContent.trim()); } return out.join(' '); };`;
const startShown = () => js(`(() => { ${WORDS} const p = document.getElementById('session'), st = p.querySelector('.sp-head .st'), f = ${BOX}, send = p.querySelector('.sp-send');
  const word = (w) => (w ? { says: words(w), tone: w.dataset.tone, turns: !!w.querySelector('svg.spin'), left: Math.round(w.getBoundingClientRect().left * 10) / 10 } : null);
  const ctl = [...document.querySelectorAll('#head .ts-session > *')].filter((e) => e.getClientRects().length);
  const you = p.querySelector('.sp-scroll .sp-you'), talk = p.querySelector('.sp-scroll').getBoundingClientRect(), box = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((n) => Math.round(n * 10) / 10); };
  return { head: words(p.querySelector('.sp-head')), word: word(st), header: ctl.map((e) => (e.classList.contains('ts-chip') ? 'chip: ' : 'button: ') + words(e)), headerWord: word(ctl[0]?.querySelector('.st')),
    follow: [...p.querySelectorAll('[data-start="follow"]')].filter((b) => b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden').length, card: Math.round(p.querySelector('.sp-cardslot').getBoundingClientRect().height),
    says: f.title, send: { off: send.disabled || send.getAttribute('aria-disabled') === 'true', title: send.title }, keys: words(document.getElementById('keyline')),
    you: you ? { says: you.querySelector('p').textContent, mark: you.querySelector('.sp-sendmark')?.getAttribute('aria-label') || '', at: box(you), whole: you.getBoundingClientRect().top >= talk.top && you.getBoundingClientRect().bottom <= talk.bottom, gap: Math.round(you.getBoundingClientRect().top - talk.top) } : null }; })()`);
const STARTING = 'It is starting. Wait, then press Enter.';
const startingWord = (w) => !!w && w.says === 'Starting' && w.tone === 'blue' && w.turns;
// FIRST is his first message: the words the fixture "begun" has as the
// session's first.
const FIRST = 'Add a rain warning to the forecast card';
if (!fx('begun', 'session').includes(`<div class="sp-you"><p>${FIRST}</p></div>`)) throw new Error('the begun fixture no longer starts with the words this check types');
await fresh();
from = s.posts.length;
await page.key('s');
await typeKeys(FIRST);
await untilRowStill();
const typedIn = await startShown();
await page.key('Enter');
const taken = await startShown();
await until(() => starts(from).length > 0);
await sleep(200);
sent = posts(from);
b0 = await box();
let bubble = await js("[...document.querySelectorAll('#session .sp-scroll .sp-you.sp-pending')].map((y) => y.querySelector('p').textContent + ' / ' + y.querySelector('.sp-sendmark').getAttribute('aria-label'))");
check('s, then his letters, then Enter, and no other key: one start-session with those words as its text and the row it showed; the box is empty with the cursor still in it, and his words stand in the transcript at once, marked Sending',
  JSON.stringify(sent.map((p) => p.type)) === JSON.stringify(['read-session-options', 'start-session']) && targetAnd(sent[1], 'shown', 'text') && sent[1].text === FIRST && sent[1].shown === 'opus/high/auto/folder/on'
  && b0.value === '' && b0.cursor && JSON.stringify(bubble) === JSON.stringify([`${FIRST} / Sending`]), { sent, b0, bubble });
check('with his letters in the box the head names Claude Code alone, the thread header has its "Claude Code" button, and the key line names Enter; in Enter\'s own frame the head says "Claude Code Starting" (blue, the arc turning) and the header\'s control is the chip "Starting"',
  typedIn.head === 'Claude Code' && JSON.stringify(typedIn.header) === JSON.stringify(['button: Claude Code s']) && /Send/.test(typedIn.keys)
  && taken.head === 'Claude Code Starting' && startingWord(taken.word) && JSON.stringify(taken.header) === JSON.stringify(['chip: Starting s']) && startingWord(taken.headerWord), { typedIn, taken });
check('in that frame "Follow this thread" is gone with its row, the box says "It is starting. Wait, then press Enter.", its Send takes no press and says why, and the key line names no Enter',
  typedIn.card > 0 && taken.follow === 0 && taken.card === 0 && taken.says === STARTING && taken.send.off && /is starting/.test(taken.send.title) && !/Send|Queue/.test(taken.keys) && /New line/.test(taken.keys), { typedIn, taken });
await page.shot('session-first-message-sent.png');
// A second Enter while it starts: there is no session yet to take it.
await typeKeys('and the wind');
await page.key('Enter');
await sleep(250);
b0 = await box();
const second = { sent: starts(from).length, said: await toastSaid(), box: b0.value };
check('a second message while it starts is not sent: Enter says "Claude Code is starting. Wait for it, then press Enter again." and his words stay in the box',
  second.sent === 1 && second.said === 'Claude Code is starting. Wait for it, then press Enter again.' && second.box === 'and the wind', second);
await js(`(() => { const f = ${BOX}; f.value = ''; f.dispatchEvent(new Event('input', { bubbles: true })); })()`);
// slk draws the session that started ("begun": his words are its first
// message, a moment after its start): his message stands where the
// page's own bubble stood, and Working where Starting stood.
const before1 = await startShown();
await show('begun');
const began = await startShown();
bubble = await js("document.querySelectorAll('#session .sp-scroll .sp-you.sp-pending').length");
const sameBox = (a, b) => a.every((n, i) => Math.abs(n - b[i]) <= 0.5);
check('when slk draws the session that started, the page\'s own bubble of his first message is gone and slk\'s stands in its place: the same words in the same box, with nothing moved',
  bubble === 0 && before1.you?.mark === 'Sending' && began.you?.mark === '' && before1.you.says === FIRST && began.you.says === FIRST && sameBox(before1.you.at, began.you.at), { bubble, before: before1.you, began: began.you });
check('Working stands where Starting stood, in the panel\'s head and in the header\'s chip, and the box says its message waits for its turn',
  began.head.startsWith('Claude Code Working') && !!before1.word && began.word?.left === before1.word.left && JSON.stringify(began.header) === JSON.stringify(['chip: Working s']) && began.says === 'It is working. Your message waits for its turn.', { before: before1, began });

// Enter as the row comes: nothing starts, and his words stay.
await fresh();
from = s.posts.length;
const rowCame = page.whenTrue(onScreen("document.querySelector('#session .sp-opt')"));
await page.key('s');
await page.type('hi', { unseen: true });
await page.key('Enter', { unseen: true, at: after(await rowCame, 20) });
await sleep(300);
const early = starts(from);
const said = await toasts();
b0 = await box();
await untilRowStill();
await page.key('Enter');
await sleep(250);
sent = starts(from);
check('Enter pressed as the row of options comes starts nothing, says why and keeps his words in the box; Enter once the row held still starts one session with them',
  !early.length && /still reading this thread|The options just changed|The panel just changed/.test(said) && b0.value === 'hi' && sent.length === 1 && sent[0].text === 'hi' && sent[0].shown === 'opus/high/auto/folder/on', { early, said, b0, sent });

// slk draws the row again changed (another slk chose fable): Enter just
// then starts nothing; Enter once the new row held still starts it.
await fresh();
await page.key('s');
await page.type('ship it');
await untilRowStill();
from = s.posts.length;
const changed = fx('prestart', 'session').replace('data-choice="opus/high/auto/folder/on"', 'data-choice="fable/high/auto/folder/on"')
  .replace('aria-label="Model: Opus 5.6, High"', 'aria-label="Model: Fable, High"').replace('<b>Opus 5.6</b>', '<b>Fable</b>');
if (changed === fx('prestart', 'session') || !changed.includes('<b>Fable</b>')) throw new Error('the prestart fixture no longer reads as this check changes it');
const rowChanged = page.whenTrue("(document.querySelector('#session .sp-opt[data-option=\"model\"] b')?.textContent || '') === 'Fable'");
state.session = changed;
s.push('session');
const rowAt = await rowChanged;
const rowRedrawn = rowAt != null;
await page.key('Enter', { unseen: true, at: rowAt });
await sleep(200);
const rowEarly = starts(from);
const rowSaid = await toastSaid();
await untilRowStill();
await page.key('Enter');
await sleep(250);
sent = starts(from);
check('the row drawn again changed: Enter just then starts nothing and says to look at the options; Enter once it held still starts with the new row',
  rowRedrawn && !rowEarly.length && rowSaid === 'The options just changed. Look at them, then press Enter again.' && sent.length === 1 && sent[0].shown === 'fable/high/auto/folder/on' && sent[0].text === 'ship it', { rowRedrawn, rowEarly, rowSaid, sent });
state.session = null;

// An empty box starts nothing, from the box or from the panel's keys.
await fresh();
await page.key('s');
await untilRowStill();
from = s.posts.length;
await page.key('Enter');
await page.key('Escape');
const out = await box();
await page.key('Enter');
await sleep(250);
b0 = await box();
check('Enter in the empty box starts nothing; Esc takes the cursor out to the panel\'s keys, where Enter puts it back in the box and starts nothing',
  !starts(from).length && !out.cursor && b0.cursor && (await js('slk.session.active()')), { sent: posts(from), out, b0 });

// The follow starts a session with no message of his, so it shows only
// over an empty box: with any text in the box it is not shown and takes
// no press, and nothing moves, its place kept. The key line names the
// way to it while it shows: Shift+Tab from the box, Tab from the panel's
// keys, and Enter once the keyboard is on it.
const followIs = () => js(`(() => { ${WORDS} const b = ${followBtn}, f = ${BOX}; return { shown: !!b && b.getClientRects().length > 0 && getComputedStyle(b).visibility !== 'hidden', box: Math.round(f.getBoundingClientRect().top * 10) / 10,
  title: b?.title || '', on: document.activeElement === b, keys: words(document.getElementById('keyline')) }; })()`);
const followEmpty = await followIs();
await page.key('x');
const followOver = await followIs();
from = s.posts.length;
await js(`(${followBtn}.click(), true)`);
await sleep(200);
const followPressed = starts(from).length;
await page.key('Backspace');
const followBack = await followIs();
check('"Follow this thread" shows over an empty box and says in its title that it starts Claude Code on this Slack thread with no message of his; with a letter in the box it is not shown, the box has not moved, and it takes no press; it shows again when the box is empty',
  followEmpty.shown && followEmpty.title === 'Start Claude Code on this Slack thread, with no message of yours: it gets first_message of [claude_code]' && !followOver.shown && followOver.box === followEmpty.box && !followPressed && followBack.shown && followBack.box === followEmpty.box, { followEmpty, followOver, followPressed, followBack });
await page.key('Escape');
const fromKeys = await followIs();
await page.key('Tab');
const onIt = await followIs();
check('the key line names the way to it while it shows: "Shift+Tab To Follow this thread" in the box (not with a letter in it), "Tab To Follow this thread" from the panel\'s keys, where Tab puts the keyboard on it and the line then says "↵ Follow this thread"',
  /Shift\+Tab To Follow this thread/.test(followEmpty.keys) && !/Follow this thread/.test(followOver.keys) && /Tab To Follow this thread/.test(fromKeys.keys) && !/Shift\+Tab/.test(fromKeys.keys) && !fromKeys.on && onIt.on && /↵ Follow this thread/.test(onIt.keys), { followEmpty: followEmpty.keys, followOver: followOver.keys, fromKeys, onIt });
await page.shot('session-follow-keyboard.png');
// The follow: a start with no text, by its button alone. Its press shows
// at once: the button gives way to the follow's own message as one on its
// way (slk's words for it, with an ellipsis where the thread's link
// comes), and the panel says Starting.
await untilFollowStill();
from = s.posts.length;
await page.click('#session [data-action="start-session"][data-start="follow"]');
const followed = await startShown();
await sleep(250);
sent = starts(from);
check('a click on "Follow this thread", once it held still, starts one session with the row it showed and no text: a follow', sent.length === 1 && targetAnd(sent[0], 'shown') && sent[0].shown === 'opus/high/auto/folder/on', sent);
check('the press shows at once: the button is gone, the follow\'s own message "/follow-slack-thread …" stands in the transcript marked Sending, and the head and the header\'s chip say Starting',
  followed.follow === 0 && followed.card === 0 && followed.you?.says === '/follow-slack-thread …' && followed.you.mark === 'Sending' && followed.head === 'Claude Code Starting' && startingWord(followed.word) && JSON.stringify(followed.header) === JSON.stringify(['chip: Starting s']), followed);
// The button the click was on is gone by then: that is no click outside
// the panel, and his keys stay in it (i is the panel's box, not Slack's).
check('after the press his keys are still in the panel: the key line is the panel\'s, not the thread\'s', await js('slk.session.active()'), await js("document.getElementById('keyline').textContent.replace(/\\s+/g, ' ').trim()"));
await page.shot('session-follow-pressed.png');
// slk refuses the follow: its message goes, and the button comes back.
await fresh();
await page.key('s');
await untilFollowStill();
await untilRowStill();
state.refuseStart = 'That thread is not pinned, so nothing was started.';
await page.click('#session [data-action="start-session"][data-start="follow"]');
await until(() => js("[...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('not pinned'))"));
state.refuseStart = '';
await sleep(200);
const unfollowed = await startShown();
check('a follow slk refuses says why in a toast; its message is gone from the transcript, the head names Claude Code alone again, and "Follow this thread" is back',
  unfollowed.you === null && unfollowed.head === 'Claude Code' && unfollowed.follow === 1 && JSON.stringify(unfollowed.header) === JSON.stringify(['button: Claude Code s']), unfollowed);
await fresh();
from = s.posts.length;
const followCame = page.whenTrue(onScreen(followBtn));
await page.key('s');
const followAt = await followCame;
page.refusedPress('a click as the follow\'s button comes', { at: after(followAt, 20) });
await page.click('#session [data-action="start-session"][data-start="follow"]');
await sleep(250);
check('a click on it as it comes starts nothing', !starts(from).length, posts(from));
// It has no letter: Shift+Tab from the box reaches it, and Enter presses it.
await untilFollowStill();
await untilRowStill();
await page.asReader(`(slk.cursor(${BOX}), true)`);
await page.key('Tab', { shift: true });
const onFollow = await js(`document.activeElement === ${followBtn}`);
from = s.posts.length;
await page.key('Enter');
await sleep(250);
sent = starts(from);
check('Shift+Tab from the box puts the cursor on "Follow this thread", and Enter there starts the follow', onFollow && sent.length === 1 && targetAnd(sent[0], 'shown'), { onFollow, sent });
// He backs out with Esc from the button: the keys go to the thread, and
// the cursor leaves the button with them, so Enter there starts nothing.
await fresh();
await page.key('s');
await untilFollowStill();
await untilRowStill();
await page.key('Tab', { shift: true });
const wasOn = await js(`document.activeElement === ${followBtn}`);
await page.key('Escape');
const backedOut = await js(`({ on: document.activeElement === ${followBtn}, keys: slk.session.active() })`);
from = s.posts.length;
await page.key('Enter');
await sleep(250);
check('Esc with the cursor on "Follow this thread" gives the keys to the thread and takes the cursor off the button: Enter then starts nothing', wasOn && !backedOut.on && !backedOut.keys && !starts(from).length, { wasOn, backedOut, sent: posts(from) });

// Where no follow can start (no first_message in [claude_code], or a
// thread with no Slack thread) nothing in the panel starts a session
// with nothing typed.
state.then = 'prestart-plain';
await fresh();
await page.key('s');
await until(() => js(rowDrawn));
state.then = 'prestart';
const plain = await js(`(() => { const p = document.getElementById('session'); return { starts: [...p.querySelectorAll('[data-action="start-session"]')].filter((b) => b.getClientRects().length && !b.closest('.sp-boxrow')).length, card: p.querySelector('.sp-cardslot').getBoundingClientRect().height }; })()`);
from = s.posts.length;
await begin('Fix the bell');
sent = starts(from);
check('where no follow can start: no button starts a session and the card takes no room; his first message starts one, with his words as its text',
  plain.starts === 0 && plain.card === 0 && sent.length === 1 && targetAnd(sent[0], 'shown', 'text') && sent[0].text === 'Fix the bell', { plain, sent });
await page.shot('session-prestart-plain-1440.png');

// slk refuses the start: the reason shows, his words come back into the
// box, and his bubble says it was not sent.
await fresh();
await page.key('s');
state.refuseStart = 'That thread is not pinned, so nothing was started.';
from = s.posts.length;
await begin('Add a rain warning');
await until(() => js("[...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('not pinned'))"));
state.refuseStart = '';
b0 = await box();
bubble = await js("[...document.querySelectorAll('#session .sp-scroll .sp-you')].map((y) => y.querySelector('p').textContent + ' / ' + (y.querySelector('.sp-sendmark')?.getAttribute('aria-label') || ''))");
check('a start slk refuses says why in a toast, gives his words back to the box, and marks his bubble Not sent',
  starts(from).length === 1 && b0.value === 'Add a rain warning' && bubble.length === 1 && bubble[0].startsWith('Add a rain warning / Not sent. That thread is not pinned'), { b0, bubble, toasts: await toasts() });
const refusedStart = await startShown();
await page.shot('session-start-refused.png');
await js(`(() => { const f = ${BOX}; f.value = ''; f.dispatchEvent(new Event('input', { bubbles: true })); })()`);
const emptied = await startShown();
check('as his words come back the head names Claude Code alone again, the header has its "Claude Code" button, the box asks for his message and its Send takes a press; "Follow this thread" has its place back, not shown over his words and shown once the box is empty',
  refusedStart.head === 'Claude Code' && JSON.stringify(refusedStart.header) === JSON.stringify(['button: Claude Code s']) && refusedStart.says === 'Tell it what to do on this computer' && !refusedStart.send.off
  && refusedStart.card > 0 && refusedStart.follow === 0 && emptied.follow === 1 && emptied.card === refusedStart.card, { refusedStart, emptied });

// Hiding the panel starts nothing and keeps his words: s is a letter in
// the box, so Esc first.
await fresh();
await page.key('s');
await typeKeys('draft');
await untilRowStill();
from = s.posts.length;
await page.key('Escape');
await page.key('s');
await sleep(250);
const hid = { shows: await panelShows(), sent: posts(from) };
await page.key('s');
await until(() => panelShows());
b0 = await box();
check('with words in the box, Esc then s hides the panel and starts nothing; s shows it again with his words and the cursor in the box',
  !hid.shows && !hid.sent.length && b0.value === 'draft' && b0.cursor, { hid, b0 });
await page.key('Escape');
from = s.posts.length;
await page.key('W');
await page.shot('session-prestart-where-menu.png');
await untilItemStill();
await page.key('j');
const whereChosen = menuChooses();
await page.key('Enter');
const chosenAt = await whereChosen;
await page.key('Enter', { unseen: true, at: after(chosenAt, 20) });
await sleep(300);
sent = posts(from);
b0 = await box();
check('before a session, W chooses where it runs; a second Enter typed right after the choice starts nothing and does not send his words',
  sent.length === 1 && sent[0].type === 'set-session-option' && sent[0].option === 'where' && sent[0].value === 'worktree' && b0.value === 'draft', { sent, b0 });
await page.click('#session .sp-head [data-action="panel"]');
await sleep(250);
check('hiding the panel before a session starts nothing', !(await panelShows()) && !starts(from).length, posts(from));

// slk refuses to read the options: nothing reads them again by itself, so
// Enter asks again and says what happened, where it said "slk is still
// reading this thread's options" for good.
state.refuseRead = 'Set [claude_code] in config.toml to follow threads.';
await fresh();
await page.key('s');
const refusedRead = await until(() => js("[...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('Set [claude_code] in config.toml'))"));
state.refuseRead = ''; // slk would read them now, were it asked
from = s.posts.length;
await page.type('hello');
await sleep(250);
const askedAlone = posts(from).filter((p) => p.type === 'read-session-options').length;
await page.key('Enter');
await sleep(100);
b0 = await box();
const unread = { askedAlone, starts: starts(from).length, reads: posts(from).filter((p) => p.type === 'read-session-options').length, said: await toastSaid() };
check('slk refusing to read the options says its reason in a toast; Enter then starts nothing and keeps his words, asks slk for the options again, and says that slk could not read them and is asking again',
  refusedRead && !unread.askedAlone && !unread.starts && b0.value === 'hello' && unread.reads === 1 && unread.said.includes("slk could not read this thread's options: Set [claude_code] in config.toml to follow threads. It is asking again. Look, then press Enter again.") && !/still reading/.test(unread.said), { unread, b0 });
// slk reads them this time: Enter, once the row held still, starts the
// session.
await until(() => js(rowDrawn));
await untilRowStill();
await page.key('Enter');
await sleep(250);
sent = starts(from);
check('once slk reads the options, Enter starts the session with his words and the row it shows', sent.length === 1 && sent[0].text === 'hello' && sent[0].shown === 'opus/high/auto/folder/on', { sent, reads: posts(from).filter((p) => p.type === 'read-session-options').length });

// ---------- Enter presses the card's button the cursor is on ----------
// As a button anywhere: Shift+Tab from the box reaches Allow and Continue
// as it reaches the follow, and Enter presses the one the cursor is on.
// The press is the browser's click on the button, so the button's own
// rule holds: one that just came takes no press inside the still time.
// Each still-time row is his own s, Shift+Tab and Enter, typed as fast as
// the panel shows: the card comes when slk has read the thread's options.
const cursorOn = () => js(`(() => { const a = document.activeElement; return a && a.closest('#session .sp-cardslot') ? [a.dataset.action, a.dataset.allow || '', a.dataset.request || ''].join(' ').trim() : ''; })()`);
const askOf = (st) => fx(st, 'session').match(/class="sp-ask" data-request="([^"]*)"/)[1];
const allowBtn = "document.querySelector('#session .sp-cardslot [data-action=\"answer-session\"][data-allow=\"true\"]')";
const contCard = "document.querySelector('#session .sp-cardslot [data-action=\"continue-session\"]')";
// asItComes shows the panel on the state name with his s, and sends
// Shift+Tab and Enter 10 and 20 ms after the card's button el comes.
const asItComes = async (name, el) => {
  state.then = name;
  await fresh();
  const came = page.whenTrue(onScreen(el));
  await page.key('s');
  const at = await came;
  state.then = 'prestart';
  await page.key('Tab', { shift: true, unseen: true, at: after(at, 10) });
  const on = await cursorOn();
  await page.key('Enter', { unseen: true, at: after(at, 20) });
  await sleep(300);
  return { came: at != null, on };
};
from = s.posts.length;
const earlyAllow = await asItComes('asks', allowBtn);
earlyAllow.sent = posts(from).filter((p) => p.type === 'answer-session');
earlyAllow.said = await toastSaid();
check('Enter on the Allow of a question that just came, the cursor on it, allows nothing and says the question just changed',
  earlyAllow.came && earlyAllow.on === `answer-session true ${askOf('asks')}` && !earlyAllow.sent.length && earlyAllow.said === 'The question just changed. Read it, then answer again.', earlyAllow);
// The card held still: Enter on Allow allows it.
await until(() => js(`slk.keyStill(${allowBtn}, performance.now())`));
await page.asReader(`(slk.cursor(${BOX}), true)`);
await page.key('Tab', { shift: true });
const onAllow = await cursorOn();
from = s.posts.length;
await page.key('Enter');
await sleep(250);
sent = posts(from);
check('with a question open, Shift+Tab from the box puts the cursor on Allow, and Enter there allows that question: one answer-session, naming its request',
  onAllow === `answer-session true ${askOf('asks')}` && sent.length === 1 && sent[0].type === 'answer-session' && sent[0].allow === true && sent[0].request === askOf('asks'), { onAllow, sent });
// Continue, on the card of a session that stopped by itself.
from = s.posts.length;
const earlyCont = await asItComes('crashed-continues', contCard);
earlyCont.sent = posts(from).filter((p) => p.type === 'continue-session');
earlyCont.said = await toastSaid();
check('Enter on the Continue of a stopped session\'s card that just came continues nothing, and says to look first',
  earlyCont.came && earlyCont.on === 'continue-session' && !earlyCont.sent.length && earlyCont.said === 'The session just stopped. Look, then click again.', earlyCont);
await untilRowStill();
await until(() => js(`slk.keyStill(${contCard}, performance.now())`));
await page.asReader(`(slk.cursor(${BOX}), true)`);
await page.key('Tab', { shift: true });
const onContinue = await cursorOn();
from = s.posts.length;
await page.key('Enter');
await sleep(250);
sent = posts(from);
check('beside a stopped session, Shift+Tab from the box puts the cursor on Continue, and Enter there continues it: one continue-session with the options its row showed',
  onContinue === 'continue-session' && sent.length === 1 && sent[0].type === 'continue-session' && sent[0].shown === 'opus/high/auto/folder/on', { onContinue, sent });
// The cursor is on Continue still: the next state slk draws takes that
// button from under it. The page says nothing of it and holds no key.
await show('following');
const afterContinue = await js("document.body.innerText.match(/Keys held|slk moved|on its own|Go on/g) || []");
check('after Enter on Continue, slk\'s draw of the session takes the button from under the cursor, and the page says nothing of slk moving', !afterContinue.length, afterContinue);

// ---------- Bypass permissions ----------
// The mode's menu offers it last while no session runs, in words, with
// the warning triangle and what it means under it. The triangle is on
// the Mode button too while that is the row's mode. The panel says what
// it means once, where the reader acts: on a card beside Continue (a
// session that stopped by itself, one slk lost); with no Continue on a
// card, in the box's foot row (before a session, while one runs, beside
// one he ended). A stopped session that ran in it, which slk can
// continue, shows it in its own row: c, Continue and his message resume
// it in that mode, and the new session he may start in its place shows
// the thread's own. A start and a continue each name the row they
// showed. The bypass-* parts are the steps an App played (internal/ui's
// playBypassSteps).
const WARNS = 'Claude Code acts without asking.';
// warning is the panel's warning as the reader sees it, null with none:
// its words, its shape, its colour (the panel's amber), that it is the
// only one and inside the panel, and where it is: in a card with
// Continue (card; beside: left of the button or on the line above it),
// or in the box's foot row (row; left: left of the row's controls, or on
// a line over them). seen says it is on screen, in the window with
// nothing over it; press says the same of the card's Continue, null with
// none. triangles counts the warning triangles in the panel, the Mode
// button's included.
const warning = () => js(`(() => { const all = [...document.querySelectorAll('#session .sp-warn')].filter((w) => w.getClientRects().length); if (!all.length) return null;
  const w = all[0], r = w.getBoundingClientRect(), p = document.getElementById('session').getBoundingClientRect();
  const on = (el) => { const q = el.getBoundingClientRect(), at = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return !!at && el.contains(at) && q.top >= 0 && q.bottom <= innerHeight; };
  const ctls = document.querySelector('#session .sp-ctls').getBoundingClientRect();
  const btn = document.querySelector('#session .sp-cardslot .sp-main'), first = w.parentElement.querySelector('.sp-btn')?.getBoundingClientRect();
  const probe = document.createElement('span'); probe.style.color = 'var(--pn-amber)'; document.getElementById('session').append(probe); const amber = getComputedStyle(probe).color; probe.remove();
  return { count: all.length, text: w.textContent.trim(), shape: !!w.querySelector('svg')?.getClientRects().length, amber: getComputedStyle(w).color === amber,
    where: w.closest('.sp-cardslot') ? 'card' : w.closest('.sp-says') ? 'row' : '',
    beside: !!btn && !!first && w.nextElementSibling === btn.parentElement && (r.right <= first.left + 0.5 || r.bottom <= first.top + 0.5),
    left: r.right <= ctls.left + 0.5 || r.bottom <= ctls.top + 0.5,
    inside: r.left >= p.left && r.right <= p.right + 0.5, lines: Math.round(r.height / 18), seen: on(w), press: btn ? on(btn) : null,
    triangles: [...document.querySelectorAll('#session .sp-warn svg, #session .sp-mark svg')].filter((t) => t.getClientRects().length).length }; })()`);
const warned = (w, where) => !!w && w.count === 1 && w.text === WARNS && w.amber && w.inside && w.seen && w.where === where
  && (where === 'card' ? w.shape && w.beside && w.press && w.lines === 1 : w.shape && w.left && w.lines === 1 && w.triangles === 2);
// mark is the warning triangle on the Mode button, null with none: amber,
// drawn, before the value.
const mark = () => js(`(() => { const m = [...document.querySelectorAll('#session .sp-opt[data-option="mode"] .sp-mark')].find((e) => e.getClientRects().length); if (!m) return null;
  const probe = document.createElement('span'); probe.style.color = 'var(--pn-amber)'; document.getElementById('session').append(probe); const amber = getComputedStyle(probe).color; probe.remove();
  return { amber: getComputedStyle(m).color === amber, shape: (m.querySelector('svg')?.getBoundingClientRect().width || 0) > 0, before: m.getBoundingClientRect().right <= m.parentElement.querySelector('b').getBoundingClientRect().left + 0.5 }; })()`);
const marked = (k) => !!k && k.amber && k.shape && k.before;
// before shows the panel of the thread before a session, drawn as part
// name once slk has read its options, with the keys in the panel (s puts
// the cursor in the box; Esc takes it out).
const before = async (name) => {
  state.then = name;
  await fresh();
  await page.key('s');
  await until(() => js(rowDrawn));
  await outOfBox();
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
    press: ok(q('.sp-cardslot :is(.sp-acts, .sp-actions)')), warn: ok(q('.sp-warn')), says: ok(q('.sp-cardslot .sp-why')), ask: ok(q('.sp-ask')),
    talk: (() => { const t = q('.sp-scroll'); return getComputedStyle(t).visibility === 'hidden' ? 'not shown' : Math.round(t.clientHeight); })(),
    // A card in a window too short for it (null: the card is whole): its
    // first line's words (why) start at the card's left (left), stand
    // left of its button and level with it (beside) or on a line of
    // their own over it (over), neither in a card with none (button),
    // and are cut with an ellipsis where the card is narrower than they
    // are (cut); whether claude's stderr shows (stderr); and the card's
    // parts are as far from its top edge as from its bottom one (pad:
    // [above, below], px).
    short: (() => { const c = q('.sp-stopped.sp-short'); if (!c) return null; const cr = c.getBoundingClientRect(), s = getComputedStyle(c);
      const shown = [...c.querySelectorAll('.sp-why, .sp-cnote, .sp-stderr, .sp-warn, .sp-btn')].filter((x) => x.getClientRects().length).map((x) => x.getBoundingClientRect());
      const why = c.querySelector('.sp-why'), words = why.querySelector('span'), wr = why.getBoundingClientRect(), b = c.querySelector('.sp-btn')?.getBoundingClientRect() ?? null, mid = (r) => (r.top + r.bottom) / 2;
      return { why: words.textContent, left: Math.abs(wr.left - cr.left - parseFloat(s.borderLeftWidth) - parseFloat(s.paddingLeft)) < 1, button: !!b, beside: !!b && wr.right <= b.left + 0.5 && Math.abs(mid(wr) - mid(b)) <= 2, over: !!b && wr.bottom <= b.top + 0.5, cut: words.scrollWidth > words.clientWidth,
        stderr: !!c.querySelector('.sp-stderr')?.getClientRects().length, pad: [Math.round(Math.min(...shown.map((r) => r.top)) - cr.top), Math.round(cr.bottom - Math.max(...shown.map((r) => r.bottom)))] }; })() }; })()`);
// The box stays under a stopped session's short card: his message
// continues the session, or starts a new one. The follow over the box,
// or the card's Continue, is press.
const allInView = (v) => v.box === true && v.row && v.foot && v.press !== false && v.warn !== false && v.ask !== false && v.says !== false;
// shortCard says a short card shows its first line whole, with these
// words, from the card's left: beside its button, or on a line of its
// own over it where the two do not fit one line; and has even padding
// above and below.
const shortCard = (v, why) => !!v.short && v.short.why === why && v.short.left && !v.short.cut && (!v.short.button || v.short.beside || v.short.over) && Math.abs(v.short.pad[0] - v.short.pad[1]) <= 1;

for (const st of ['following', 'options', 'asks', 'stopped']) {
  await show(st);
  const none = { warning: await warning(), mark: await mark() };
  check(`${st}: a row whose mode is not Bypass permissions shows no warning and no triangle`, none.warning === null && none.mark === null, none);
}
await intoPanel();
from = s.posts.length;
await page.key('p');
md = await modes();
sh = await shapes();
check('p with no session running opens the picker with the mode\'s list: five shapes on one line, Bypass permissions last, its name in its title and its label and what it means in its description',
  md.shows && same(md.items, MODES({ auto: '*<' })) && same(sh.map((x) => x.title), ['Ask first', 'Accept edits', 'Plan', 'Auto', 'Bypass permissions']) && sh[4]?.label === 'Bypass permissions' && sh[4]?.line === WARNS && sh.every((x) => x.name === 0)
  && new Set(sh.map((x) => x.box[1])).size === 1, { md, sh });
// slots is the shape's slot of each row of the open menu's list for
// option: where it ends (the name starts there), and which rows have a
// shape in it, in the panel's amber or not.
const slots = (option) => js(`(() => { const probe = document.createElement('span'); probe.style.color = 'var(--pn-amber)'; document.body.append(probe); const amber = getComputedStyle(probe).color; probe.remove();
  return [...document.querySelectorAll('.sp-menu [data-option="${option}"] .sp-ois')].map((e) => ({ ends: Math.round(e.getBoundingClientRect().right * 10) / 10, shape: !!e.querySelector('svg')?.getClientRects().length, amber: getComputedStyle(e).color === amber })); })()`);
let sl = await slots('mode');
check('its shape is the warning triangle, amber, and no other shape is amber; it is not the list\'s choice until he picks it: no ring and no check',
  sl.length === 5 && sl.every((x) => x.shape) && sl.slice(0, 4).every((x) => !x.amber) && sl[4].amber && !sh[4]?.ring && sh[4]?.mark === '', { sl, sh });
await untilItemStill();
await page.key('j');
md = await modes();
check('with the keyboard on it the list says "Bypass permissions" and "Claude Code acts without asking." under the row', same(md.items, MODES({ auto: '*', bypassPermissions: '<' })) && same(md.says, ['Bypass permissions', WARNS]), md);
await page.shot('session-bypass-mode-list.png');
await page.key('Enter');
await afterMenu();
await sleep(250);
sent = posts(from);
check('j then Enter on it sends set-session-option mode bypassPermissions', sent.length === 1 && sent[0].type === 'set-session-option' && sent[0].option === 'mode' && sent[0].value === 'bypassPermissions' && targetAnd(sent[0], 'option', 'value', 'for') && sent[0].for === nowFor(), sent);

await before('prestart');
let warn = await warning();
check('before a session, with another mode chosen: no warning', warn === null, warn);
await before('bypass-picked');
r = await row();
warn = await warning();
let mk = await mark();
check('Bypass permissions chosen before a session: the row says so with the amber triangle before the value, and its warning shows in the box\'s own row, where he acts, amber with the warning triangle and the words',
  r.includes('Bypass permissions') && marked(mk) && warned(warn, 'row'), { r, mk, warn });
from = s.posts.length;
await begin();
sent = starts(from);
check('his first message then starts one session, and the row it names holds bypassPermissions', sent.length === 1 && targetAnd(sent[0], 'shown', 'text') && sent[0].shown === 'fable/high/bypassPermissions/folder/on/fast', sent);

await show('bypass-running');
await intoPanel();
r = await row();
warn = await warning();
mk = await mark();
fixed = await setAt();
check('a session running with it: the mode\'s chip says Bypass permissions with the triangle, the warning is at the left of the box\'s foot row with its triangle before its words, and Chrome On as before it started',
  r.includes('Bypass permissions') && marked(mk) && warned(warn, 'row') && r.includes('Chrome On') && setOnce(fixed), { r, mk, warn, fixed });
await page.key('p');
md = await modes();
sh = await shapes();
ft = await footAt();
sl = await slots('mode');
check('p there shows the mode\'s list with Bypass permissions as the session\'s mode, so the reader can change to another: its part has the check and the amber triangle and no word, as wide as each of the other four on their one line, its name stands under the row, and the foot\'s button says Bypass permissions with the triangle, amber',
  md.shows && same(md.items, MODES({ bypassPermissions: '*<' })) && !sh[4]?.ring && sh[4]?.mark === '✓' && sh[4]?.before && sl[4].amber && sh.every((x) => x.name === 0 && Math.abs(x.box[2] - sh[0].box[2]) <= 0.5) && sh.slice(0, 4).every((x) => x.mark === '') && new Set(sh.map((x) => x.box[1])).size === 1 && md.says?.[0] === 'Bypass permissions'
  && md.button === 'Bypass permissions' && md.label === 'Mode: Bypass permissions' && ft.shape && ft.amber && ft.list?.inside, { md, sh, sl, ft });
await page.shot('session-bypass-running-mode-menu.png');
await page.key('Escape');
await afterMenu();

await show('bypass-stored');
await intoPanel();
r = await row();
warn = await warning();
const offers = await js(`!!${contBtn}`);
mk = await mark();
fixed = await setAt();
check('a stored session that ran with it, which he ended: no card and no Continue button; the row is the session\'s own (no "Next session"): Bypass permissions with the triangle, which c and his message continue it in, Chrome On as it ran, set at start, and the warning at the left of the box\'s foot row',
  !offers && !r.includes('Next session') && r.includes('Bypass permissions') && marked(mk) && r.includes('Chrome On') && setOnce(fixed) && warned(warn, 'row'), { offers, r, mk, warn, fixed });
await untilRowStill();
await untilSendStill();
from = s.posts.length;
await page.key('c');
await sleep(250);
sent = posts(from).filter((p) => p.type === 'continue-session');
check('c continues it, naming the row it showed: its options, in bypassPermissions', sent.length === 1 && targetAnd(sent[0], 'shown') && sent[0].shown === 'fable/high/bypassPermissions/folder/on/fast', sent);
// His message continues it, as its row says: in the mode it ran in. A
// new session in its place, from the list of actions, starts with the
// thread's own mode. (slk took the continue and draws the session again
// first: while it is on its way the box sends nothing.)
await show('bypass-stored');
await intoPanel();
await untilSendStill(); // the box's button is a new one once the continue is over
from = s.posts.length;
await begin('Try the other way');
sent = posts(from);
check('his message to that session continues it, naming the row it showed: send-to-session with his words, in bypassPermissions',
  sent.length === 1 && sent[0].type === 'send-to-session' && targetAnd(sent[0], 'shown', 'text') && sent[0].text === 'Try the other way' && sent[0].shown === 'fable/high/bypassPermissions/folder/on/fast', sent);
await show('bypass-stored');
await intoPanel();
await asNew();
r = await row();
warn = await warning();
mk = await mark();
check('"Start a new session" in the list of actions shows the new session\'s row beside it: the thread\'s own mode (Auto, the one a session starts in: no chip, no triangle, no warning), Chrome On, and no "Next session"',
  !r.includes('Next session') && (await modeIs()) === 'Auto' && (await modeChip()) === null && !r.includes('Bypass permissions') && r.includes('Chrome On') && mk === null && warn === null, { r, mk, warn });
await page.shot('session-bypass-stored-as-new.png');
// No row asks for a choice that sends nothing. On the new session's row
// Bypass permissions is not the chosen mode, so choosing it is sent (the
// page sends no choice of the item marked chosen); on the stopped
// session's own row it is the chosen one.
await page.key('Escape');
await page.key('p');
await untilItemStill();
md = await modes();
await page.key('j');
from = s.posts.length;
await page.key('Enter');
await afterMenu();
await sleep(250);
sent = posts(from);
check('on the new session\'s row the mode\'s list marks Auto as the session\'s mode, and Bypass permissions chosen there is sent (set-session-option mode bypassPermissions)',
  same(md.items, MODES({ auto: '*<' })) && sent.length === 1 && sent[0].type === 'set-session-option' && sent[0].option === 'mode' && sent[0].value === 'bypassPermissions', { md, sent });
check('that choice names the new session\'s panel, not the stopped session (for: new): slk arms it for the new session alone',
  sent.length === 1 && targetAnd(sent[0], 'option', 'value', 'for') && sent[0].for === 'new' && nowFor() !== 'new', { sent, own: nowFor() });
from = s.posts.length;
await page.asReader(`(slk.cursor(${BOX}), true)`);
await page.type('Start over');
await untilRowStill();
await untilSendStill();
await page.key('Enter');
await sleep(250);
sent = posts(from);
check('his message in the new session\'s panel starts one with his words and the row that panel shows, in the thread\'s own mode: no bypassPermissions',
  sent.length === 1 && sent[0].type === 'start-session' && targetAnd(sent[0], 'shown', 'text') && sent[0].text === 'Start over' && sent[0].shown === 'fable/high/auto/folder/on/fast', sent);
check('after that Enter his keys are still in the panel', await js('slk.session.active()'), await js("document.getElementById('keyline').textContent.replace(/\\s+/g, ' ').trim()"));
await show('bypass-stored');
await intoPanel();
await page.key('p');
await untilItemStill();
md = await modes();
check('on the stopped session\'s own row the mode\'s list marks Bypass permissions as the session\'s mode, so he can change to another', md.shows && same(md.items, MODES({ bypassPermissions: '*<' })), md);
await page.key('Escape');
await afterMenu();
// The two panels hold two choices. A choice names the panel it was made
// in (the stopped session by its start, or the new one) and shows on
// that panel's row alone: one made on the stopped session's own row is
// not on the new session's, and the reverse.
await show('ended');
await intoPanel();
{
  const own = nowFor();
  await page.key('p');
  await untilItemStill();
  await page.key('k');
  from = s.posts.length;
  await page.key('Enter');
  await afterMenu();
  await sleep(250);
  sent = posts(from);
  r = await row();
  check('a mode chosen on the stopped session\'s own row names that session (for: its start, a number) and shows on its row',
    /^\d+$/.test(own) && sent.length === 1 && sent[0].type === 'set-session-option' && targetAnd(sent[0], 'option', 'value', 'for') && sent[0].for === own && sent[0].value === 'plan' && r.includes('Plan'), { own, sent, r });
  await asNew();
  r = await row();
  check('the new session\'s row beside it does not have that choice: its mode is the thread\'s, Auto, the one a session starts in, with no chip', (await modeIs()) === 'Auto' && (await modeChip()) === null && !r.includes('Plan'), r);
  await page.key('Escape');
  await page.key('p');
  await untilItemStill();
  await page.key('k');
  await page.key('k');
  from = s.posts.length;
  await page.key('Enter');
  await afterMenu();
  await sleep(250);
  sent = posts(from);
  r = await row();
  check('a mode chosen on the new session\'s row names the new session (for: new) and shows on that row',
    sent.length === 1 && sent[0].type === 'set-session-option' && targetAnd(sent[0], 'option', 'value', 'for') && sent[0].for === 'new' && sent[0].value === 'acceptEdits' && r.includes('Accept edits'), { sent, r });
  await page.key('Escape');
  await until(() => js("document.querySelector('#session .sp-head .st')?.textContent.trim() === 'Stopped'"));
  r = await row();
  check('Esc back: the stopped session\'s own row does not have the new session\'s choice', !r.includes('Accept edits') && (await js("document.querySelector('#session .sp-head .st')?.textContent.trim()")) === 'Stopped', r);
}
// A session that ran in Bypass permissions and stopped by itself: a
// press on its card's Continue names that mode, as c and his message do
// beside one he ended.
await show('crashed-bypass');
await intoPanel();
await untilRowStill();
await until(() => js(`(() => { const b = ${contBtn}; return !!b && slk.keyStill(b, performance.now()); })()`));
from = s.posts.length;
await page.click('#session [data-action="continue-session"]');
await sleep(250);
sent = posts(from).filter((p) => p.type === 'continue-session');
check('a press on Continue of a session that ran in Bypass permissions and stopped by itself continues it naming the row it showed, in bypassPermissions',
  sent.length === 1 && targetAnd(sent[0], 'shown') && sent[0].shown === 'opus/high/bypassPermissions/folder/on', sent);
// A thread whose config.toml names it as the default: the row shows it
// and slk refuses the start until the reader chooses a mode. No mode is
// marked chosen, so Bypass permissions chosen there is sent too.
await before('bypass-default');
r = await row();
warn = await warning();
await page.key('p');
await untilItemStill();
md = await modes();
for (let i = 0; i < 4; i++) await page.key('j');
const atBypass = await js("document.querySelector('.sp-menu .sp-oi.at')?.dataset.value");
from = s.posts.length;
await page.key('Enter');
await afterMenu();
await sleep(250);
sent = posts(from);
check('a thread whose config names Bypass permissions as the default: the row says it in its chip, with its warning (the config\'s default or not, Bypass permissions always has its chip); the mode\'s list marks no mode as chosen, the foot\'s button says Bypass permissions as the chip does, and Bypass permissions chosen there is sent',
  r.includes('Bypass permissions') && warned(warn, 'row') && same(md.items, MODES({ default: '<' })) && md.button === 'Bypass permissions' && md.label === 'Mode: Bypass permissions' && atBypass === 'bypassPermissions'
  && sent.length === 1 && sent[0].type === 'set-session-option' && sent[0].option === 'mode' && sent[0].value === 'bypassPermissions', { r, warn, md, atBypass, sent });

// The same thread once that session's record is gone: slk reads the
// thread's kept options, which never hold it.
await before('bypass-next');
r = await row();
warn = await warning();
from = s.posts.length;
await begin();
sent = starts(from);
check('the thread\'s next panel after a session that ran with it starts on Auto, with no warning, and its start names no bypassPermissions',
  (await modeIs()) === 'Auto' && (await modeChip()) === null && warn === null && sent.length === 1 && sent[0].shown === 'fable/high/auto/folder/on/fast' && !JSON.stringify(sent).includes('bypass'), { r, warn, sent });

// ---------- A chip the box does not show ----------
// The mode at its default has no chip. slk draws the row in Plan and in
// Auto again, so the chip that is not shown is a new one nothing has
// asked the page about: his Enter long after starts the session (a chip
// with no place holds no press back), and his Enter 100 ms after the
// Plan chip went starts nothing, as after any change of the row.
await before('prestart');
const asPlan = (html) => html.replace('aria-label="Mode: Auto"', 'aria-label="Mode: Plan"').replace('<b>Auto</b>', '<b>Plan</b>').replace(' data-default="true"', '');
const noModeChip = `!document.querySelector('#session .sp-opt[data-option="mode"]')?.getClientRects().length`;
for (const [ms, word] of [[1500, 'long after'], [100, '100 ms after']]) {
  state.session = asPlan(fx('prestart', 'session'));
  s.push('session');
  const came = await until(async () => (await modeChip()) === 'Plan');
  await untilRowStill();
  const went = page.whenTrue(noModeChip);
  state.session = null;
  s.push('session');
  const wentAt = await went;
  await page.asReader(`(slk.cursor(${BOX}), true)`);
  await page.type('Add a rain warning');
  from = s.posts.length;
  await page.key('Enter', { unseen: true, at: after(wentAt, ms) });
  await sleep(250);
  sent = starts(from);
  const said = await toasts();
  if (ms > 400) check(`his Enter ${word} slk drew the row with the mode at its default again, which has no chip, starts the session with what the row shows: a chip the box does not show holds no press back`, came && sent.length === 1 && /\/auto\//.test(sent[0].shown), { came, sent, said });
  else check(`his Enter ${word} the mode's chip went (slk drew the mode at its default again) starts nothing and says the options just changed: the row changed, shown or not`, came && !sent.length && said.includes('The options just changed. Look at them, then press Enter again.'), { came, sent, said });
  await page.asReader(`(${BOX}.value = '', ${BOX}.dispatchEvent(new Event('input', { bubbles: true })), true)`);
  took();
  await before('prestart');
}

// ---------- The search field's keys never choose a mode ----------
// With the mode's list shown, the cursor going into "Search models" (a
// click) hides the list and puts the keyboard on the session's model, as
// / does from a list: in the field ↑, ↓ and Enter act among the models,
// by whichever door the list was shown. The mode is the option that
// widens what a session may do, and Bypass permissions is one ↓ from Auto.
const FIELD = '.sp-menu .lfilter input';
const untilClickable = (sel) => until(() => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e?.getClientRects().length) return false; const r = e.getBoundingClientRect(); return slk.clickWaits(r.left + r.width / 2, r.top + r.height / 2) === 0; })()`));
const fieldNow = async () => ({ ...(await js(`(() => { const i = document.querySelector('.sp-menu .sp-oi.at'); return { field: document.activeElement === document.querySelector(${JSON.stringify(FIELD)}), at: i ? i.dataset.option + ' ' + i.dataset.value : '', line: [...document.querySelectorAll('#hints > *')].map((h) => h.textContent.trim().replace(/\s+/g, ' ')) }; })()`)), shows: (await modes()).shows });
const DOORS = {
  p: () => page.key('p'),
  'the foot\'s button': async () => {
    await page.key('m');
    await untilClickable('.sp-menu .sp-mode');
    await page.click('.sp-menu .sp-mode');
  },
  'the mode\'s chip': async () => {
    state.session = asPlan(fx('prestart', 'session'));
    s.push('session');
    await until(async () => (await modeChip()) === 'Plan');
    await untilClickable('#session .sp-opt[data-option="mode"]');
    await page.click('#session .sp-opt[data-option="mode"]');
  },
  'the list of actions': () => runRow('Choose the permission mode…'),
};
const byDoor = {};
for (const [door, open] of Object.entries(DOORS)) {
  byDoor[door] = {};
  // First ↓ and Enter in the field; then the letters and arrows that move
  // in the mode's row, and Enter.
  for (const [part, keys] of [['arrow', ['ArrowDown']], ['letters', ['l', 'j', 'h', 'k', 'ArrowDown', 'ArrowUp', 'ArrowDown']]]) {
    await before('prestart');
    from = s.posts.length;
    await open();
    const shown = await until(async () => (await modes()).shows);
    await untilClickable(FIELD);
    await page.click(FIELD);
    const inIt = await fieldNow();
    for (const k of keys) await page.key(k);
    await untilItemStill();
    const moved = await fieldNow();
    await page.key('Enter');
    await sleep(250);
    byDoor[door][part] = { shown, inIt, moved, sent: posts(from).map((p) => `${p.option} ${p.value}`) };
    for (let i = 0; i < 3 && (await menu()).open; i++) await page.key('Escape');
    await afterMenu();
    state.session = null;
  }
}
const viaP = byDoor.p.arrow;
check('p, then a click in "Search models": the mode\'s list is hidden and the keyboard is on the session\'s model, the key line names the field\'s keys and no ← →; ↓ there goes to the next model and Enter chooses that model, never a mode',
  viaP.shown && viaP.inIt.field && !viaP.inIt.shows && /^model /.test(viaP.inIt.at) && !viaP.inIt.line.some((h) => /[←→]/.test(h)) && /^model /.test(viaP.moved.at) && viaP.moved.at !== viaP.inIt.at
  && same(viaP.sent, [viaP.moved.at]), viaP);
const sentModes = Object.entries(byDoor).flatMap(([door, parts]) => Object.entries(parts).filter(([, x]) => !x.shown || !x.inIt.field || x.inIt.shows || x.sent.some((p) => /^mode /.test(p))).map(([part, x]) => ({ door, part, ...x })));
check('by every door to the mode\'s list (p, the foot\'s button, the mode\'s chip, the list of actions) the cursor in "Search models" hides the list, and no key typed there sends a mode: ↓ and Enter, and l, j, h, k, ↓, ↑, ↓ and Enter',
  !sentModes.length && Object.keys(byDoor).length === 4, { sentModes, sent: Object.fromEntries(Object.entries(byDoor).map(([door, parts]) => [door, Object.values(parts).map((x) => x.sent)])) });

// ---------- A press on a shape chooses the mode the words name ----------
// The words under the row name the shape a press would choose: a pointer
// that moves inside a shape the keyboard is not on (the list came to
// show under a pointer at rest, or an arrow key took the keyboard away)
// puts the keyboard on it; and a press on a shape the words do not name
// names it and chooses nothing.
const cellAt = (v) => js(`(() => { const r = document.querySelector('.sp-menu .sp-oi[data-option="mode"][data-value="${v}"]').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()`);
const namedNow = async () => ({ says: (await modes()).says?.[0] ?? null, at: await js("document.querySelector('.sp-menu .sp-oi.at')?.dataset.value ?? ''") });
await before('prestart');
await page.key('p');
await until(async () => (await modes()).shows);
const bypassAt = await cellAt('bypassPermissions');
await page.key('Escape');
await afterMenu();
await page.mouse(...bypassAt);
from = s.posts.length;
await page.key('p');
await until(async () => (await modes()).shows);
await untilClickable('.sp-menu .sp-oi[data-option="mode"][data-value="bypassPermissions"]');
const atRest = await namedNow();
await page.mouse(bypassAt[0] + 2, bypassAt[1]);
const afterMove = await namedNow();
await page.mouse(bypassAt[0] + 2, bypassAt[1], true);
await sleep(250);
let pressSent = posts(from).map((p) => `${p.option} ${p.value}`);
check('the mode\'s list came to show under a pointer at rest in Bypass permissions\' shape (the words say Auto): its first move inside the shape puts the keyboard there and the words say Bypass permissions, and the press then sends the mode the words named',
  atRest.says === 'Auto' && afterMove.says === 'Bypass permissions' && afterMove.at === 'bypassPermissions' && same(pressSent, ['mode bypassPermissions']), { atRest, afterMove, pressSent });
for (let i = 0; i < 2 && (await menu()).open; i++) await page.key('Escape');
await afterMenu();
await before('prestart');
await page.mouse(2, 2);
from = s.posts.length;
await page.key('p');
await until(async () => (await modes()).shows);
const planCell = await cellAt('plan');
await page.mouse(planCell[0] - 3, planCell[1]);
await page.mouse(...planCell);
const onPlanCell = await namedNow();
await page.key('ArrowRight');
const keyAway = await namedNow();
await page.mouse(planCell[0] + 2, planCell[1]);
const movedBack = await namedNow();
await untilItemStill();
await page.mouse(planCell[0] + 2, planCell[1], true);
await sleep(250);
pressSent = posts(from).map((p) => `${p.option} ${p.value}`);
check('an arrow key took the keyboard off the shape the pointer is in (Plan; the words say Auto): the pointer\'s next move inside Plan puts the keyboard back on it and the words say Plan, and the press sends Plan',
  onPlanCell.says === 'Plan' && keyAway.says === 'Auto' && movedBack.says === 'Plan' && movedBack.at === 'plan' && same(pressSent, ['mode plan']), { onPlanCell, keyAway, movedBack, pressSent });
for (let i = 0; i < 2 && (await menu()).open; i++) await page.key('Escape');
await afterMenu();
// A press with no move of the pointer at all; then one 150 ms after it,
// and one once the name has been under the row for the still time.
await before('prestart');
await page.mouse(...bypassAt);
from = s.posts.length;
await page.key('p');
await until(async () => (await modes()).shows);
await untilClickable('.sp-menu .sp-oi[data-option="mode"][data-value="bypassPermissions"]');
const namedAt = page.whenTrue("document.querySelector('.sp-menu .sp-oi.at')?.dataset.value === 'bypassPermissions'");
page.refusedPress('a click on a shape the words under the row do not name');
await page.mouse(...bypassAt, true);
await sleep(150);
const unnamed = { ...(await namedNow()), sent: posts(from).map((p) => `${p.option} ${p.value}`), toast: await toasts(), shows: (await modes()).shows };
page.refusedPress('a click on the shape 150 ms after a press named it', { at: after(await namedAt, 150) });
await page.mouse(...bypassAt, true);
await sleep(150);
const soon = { sent: posts(from).map((p) => `${p.option} ${p.value}`), toast: await toasts(), shows: (await modes()).shows };
await afterMenu();
await page.mouse(...bypassAt, true);
await sleep(250);
const rested = posts(from).map((p) => `${p.option} ${p.value}`);
check('a press on a shape the words under the row do not name (the pointer at rest in Bypass permissions\' shape as the list came to show, the words say Auto) chooses nothing: it puts the keyboard on the shape, the words name it, and a toast says to read it and click again; a press 150 ms after that chooses nothing either and says the name just changed; the press after the still time sends it',
  !unnamed.sent.length && unnamed.shows && unnamed.says === 'Bypass permissions' && unnamed.at === 'bypassPermissions' && /Bypass permissions is now named under the row/.test(unnamed.toast) && !soon.sent.length && soon.shows && /The name under the row just changed/.test(soon.toast) && same(rested, ['mode bypassPermissions']), { unnamed, soon, rested });
for (let i = 0; i < 2 && (await menu()).open; i++) await page.key('Escape');
await afterMenu();
// A press waits when the name under the row was changed by something
// other than the device he presses with. A click on a shape the pointer
// came onto is his own aim at a shape he sees, and waits for nothing;
// Enter chooses the keyboard's shape, which the pointer just changed, so
// it waits out the still time from then.
await before('prestart');
await page.mouse(2, 2);
from = s.posts.length;
await page.key('p');
await until(async () => (await modes()).shows);
await untilClickable('.sp-menu .sp-oi[data-option="mode"][data-value="plan"]');
let cameOn = page.whenTrue("document.querySelector('.sp-menu .sp-oi.at')?.dataset.value === 'plan'");
await page.mouse(planCell[0] - 3, planCell[1]);
await page.mouse(...planCell);
const aimed = await namedNow();
page.refusedPress('a click 150 ms after the pointer came onto a shape, at its own time: the row holds that it is taken', { at: after(await cameOn, 150) });
await page.mouse(...planCell, true);
await sleep(250);
const aimedSent = posts(from).map((p) => `${p.option} ${p.value}`);
check('the pointer comes onto Plan\'s shape (the words say Plan) and a click 150 ms later chooses Plan: his own aim at a shape he sees waits for nothing',
  aimed.says === 'Plan' && aimed.at === 'plan' && same(aimedSent, ['mode plan']), { aimed, aimedSent, toast: await toasts() });
for (let i = 0; i < 2 && (await menu()).open; i++) await page.key('Escape');
await afterMenu();
await before('prestart');
await page.mouse(2, 2);
from = s.posts.length;
await page.key('p');
await until(async () => (await modes()).shows);
await untilClickable('.sp-menu .sp-oi[data-option="mode"][data-value="bypassPermissions"]');
const byKey = await namedNow();
cameOn = page.whenTrue("document.querySelector('.sp-menu .sp-oi.at')?.dataset.value === 'bypassPermissions'");
await page.mouse(bypassAt[0] - 3, bypassAt[1]);
await page.mouse(...bypassAt);
const cameAt = await cameOn;
const byPointer = await namedNow();
await page.key('Enter', { unseen: true, at: after(cameAt, 60) });
await sleep(150);
const enterSoon = { sent: posts(from).map((p) => `${p.option} ${p.value}`), toast: await toasts(), shows: (await modes()).shows };
await page.key('Enter', { unseen: true, at: after(cameAt, 450) });
await sleep(250);
const enterLater = posts(from).map((p) => `${p.option} ${p.value}`);
check('p (the keyboard on Auto, the words say Auto), then the pointer comes onto Bypass permissions\' shape (the words say Bypass permissions): Enter 60 ms later chooses nothing, the list stays, and a toast says "The name under the row just changed. Read it, then press Enter again."; Enter 450 ms after the name changed sends it',
  byKey.says === 'Auto' && byKey.at === 'auto' && byPointer.says === 'Bypass permissions' && byPointer.at === 'bypassPermissions' && !enterSoon.sent.length && enterSoon.shows && enterSoon.toast.includes('The name under the row just changed. Read it, then press Enter again.') && same(enterLater, ['mode bypassPermissions']), { byKey, byPointer, enterSoon, enterLater });
for (let i = 0; i < 2 && (await menu()).open; i++) await page.key('Escape');
await afterMenu();
// The same wait after a press named the shape: Enter 60 ms after it.
await before('prestart');
await page.mouse(...bypassAt);
from = s.posts.length;
await page.key('p');
await until(async () => (await modes()).shows);
await untilClickable('.sp-menu .sp-oi[data-option="mode"][data-value="bypassPermissions"]');
cameOn = page.whenTrue("document.querySelector('.sp-menu .sp-oi.at')?.dataset.value === 'bypassPermissions'");
page.refusedPress('a click on a shape the words under the row do not name, before an Enter');
await page.mouse(...bypassAt, true);
const pressedAt = await cameOn;
await page.key('Enter', { unseen: true, at: after(pressedAt, 60) });
await sleep(150);
const enterAfterPress = { sent: posts(from).map((p) => `${p.option} ${p.value}`), toast: await toasts(), shows: (await modes()).shows };
check('a press named Bypass permissions\' shape (the pointer was at rest in it): Enter 60 ms after that press chooses nothing either, with the key\'s words',
  !enterAfterPress.sent.length && enterAfterPress.shows && enterAfterPress.toast.includes('The name under the row just changed. Read it, then press Enter again.'), enterAfterPress);
for (let i = 0; i < 2 && (await menu()).open; i++) await page.key('Escape');
await afterMenu();
await before('prestart');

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
  await until(async () => (await modes()).shows);
  let pl = await place('model');
  ft = await footAt();
  sh = await shapes();
  check(`${w}: p opens the model's picker where m does, 6 px over the model's chip, inside the window and the box, and the mode's list with Bypass permissions is whole inside it over the foot's button, their right edges in line, 288 px wide or, in a picker too narrow for that beside the models' names, the picker's inner width, its five shapes on one line`,
    pl.inWindow && pl.at && pl.over === 6 && pl.inBox && pl.width === Math.min(552, pl.boxWidth) && !!ft.list && ft.list.inside && ft.list.right === 0 && (ft.list.width === 288 || ft.list.left === 12) && sh.length === 5 && new Set(sh.map((x) => x.box[1])).size === 1, { pl, ft, sh });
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
  check(`${w}: chosen before a session, the warning is inside the panel, at the left of the box's foot row, and the one left edge holds`, warned(warn, 'row') && marked(await mark()) && oneEdge(e), { warn, e });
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
  check(`${w}: the row's line "Fast mode is off" with Bypass permissions chosen: the line over the warning, both at the one left edge`,
    noted === 'Fast mode is off: Opus 5.6 has none.' && JSON.stringify(e.lines.map(([what]) => what)) === JSON.stringify(['sp-onote', 'sp-warn']) && oneEdge(e) && warned(warn, 'row'), { noted, e, warn });
  await page.shot(`session-fast-off-bypass-${w}.png`);
  await page.key('m');
  await until(async () => (await menu()).open);
  modelWidths[w].push((await place('model')).width);
  await page.key('Escape');
  await afterMenu();
  // crashed-bypass stopped by itself: its card has Continue, and the
  // warning beside it. bypass-stored he ended: no card.
  for (const st of ['bypass-running', 'crashed-bypass', 'bypass-stored']) {
    await show(st);
    warn = await warning();
    e = await edges();
    check(`${w}: ${st}, the warning is inside the panel, ${st === 'crashed-bypass' ? 'on its card beside Continue, or on the line above it' : 'at the left of the box\'s foot row'}, and the one left edge holds`,
      warned(warn, st === 'crashed-bypass' ? 'card' : 'row') && oneEdge(e), { warn, e });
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
let narrow = await js(`(() => { const box = document.querySelector('#session .sp-boxrow').getBoundingClientRect(), els = [...document.querySelectorAll('#session .sp-ctls .sp-opt, #session .sp-ctls .sp-send')].filter((c) => c.getClientRects().length).sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left), cs = els.map((c) => c.getBoundingClientRect());
  const mid = (r) => (r.top + r.bottom) / 2; return { order: els.map((c) => c.dataset.option || 'send'), level: cs.every((r) => Math.abs(mid(r) - mid(cs[0])) < 1), inside: cs.every((r) => r.left >= box.left && r.right <= box.right), gaps: cs.slice(1).every((r, i) => r.left >= cs[i].right - 0.5),
    cut: [...document.querySelectorAll('#session .sp-ctls .sp-opt b')].filter((b) => b.getClientRects().length && b.scrollWidth > b.clientWidth).map((b) => b.textContent), tight: document.querySelector('#session .sp-ctls').dataset.tight }; })()`);
warn = await warning();
check('1200: a session running in Bypass permissions, the warning at the left of the box\'s foot row and the mode\'s chip, the model\'s and Send on one line, in that order, inside the box, no name cut', warned(warn, 'row') && same(narrow.order, ['mode', 'model', 'send']) && narrow.level && narrow.inside && narrow.gaps && !narrow.cut.length, { narrow, warn });
// End session keeps its name at that width, in every state word.
for (const st of ['asks', 'working', 'following', 'reconnecting']) {
  await show(st);
  const head = await js(`(() => { const h = document.querySelector('#session .sp-head'), nm = h.querySelector('.sp-end .nm'), end = h.querySelector('.sp-end').getBoundingClientRect(), word = h.querySelector('.st').getBoundingClientRect(), p = document.getElementById('session').getBoundingClientRect();
    return { name: nm?.getClientRects().length ? nm.textContent : '', word: h.querySelector('.st').textContent, clear: word.right <= end.left + 0.5, inside: h.querySelector('[data-action="panel"]').getBoundingClientRect().right <= p.right, width: Math.round(p.width) }; })()`);
  check(`1200, ${st}: End session shows its name beside its shape, clear of the state word`, head.name === 'End session' && head.clear && head.inside, head);
  if (st === 'asks') await page.shot('session-head-1200.png');
}
// A short window under 1100 px: the panel is under the thread. The box,
// the whole row, the foot, and the card's button with its warning stay
// on screen above the key line: a stopped session's card becomes one
// row, its first line (why it stopped) at the left of its button, then
// the panel takes the height it needs from the thread. A session that
// failed keeps claude's lines, which say why. One he ended has no card.
// An ask's card stays whole.
for (const [w, h] of [[960, 520], [760, 600]]) {
  await page.size(w, h);
  await before('bypass-picked');
  warn = await warning();
  let v = await inView();
  check(`${w}x${h}: chosen before a session, the box, the row with the warning at its left, the foot and "Follow this thread" over the box are all on screen`, warned(warn, 'row') && allInView(v) && v.press === true, { warn, v });
  await page.shot(`session-bypass-picked-${w}x${h}.png`);
  await before('fast-went-off-bypass');
  warn = await warning();
  v = await inView();
  check(`${w}x${h}: with the row's line "Fast mode is off" too, all of it is on screen`, warned(warn, 'row') && allInView(v) && v.press === true, { warn, v });
  await page.shot(`session-fast-off-bypass-${w}x${h}.png`);
  await show('bypass-stored');
  warn = await warning();
  v = await inView();
  check(`${w}x${h}: a stored session that ran with it, which he ended: no card, and the box, the row with the warning at its left and the foot are all on screen`,
    warned(warn, 'row') && allInView(v) && v.short === null && v.says === null && v.press === null, { warn, v });
  await page.shot(`session-bypass-stored-${w}x${h}.png`);
  await show('crashed-bypass');
  warn = await warning();
  v = await inView();
  check(`${w}x${h}: a session in it that crashed, which slk can continue, the box, the row, the foot, Continue and the warning beside it are all on screen, and so are claude's lines: "Claude Code exited with code 3." whole, claude's lines under it, then the warning and the button`,
    warned(warn, 'card') && allInView(v) && v.press === true && shortCard(v, 'Claude Code exited with code 3.') && v.short.stderr && v.short.over, { warn, v });
  await page.shot(`session-crashed-bypass-${w}x${h}.png`);
  await show('bypass-running');
  warn = await warning();
  v = await inView();
  check(`${w}x${h}: a session running with it, the box, the row with the warning after the mode and the foot are all on screen`, warned(warn, 'row') && allInView(v), { warn, v });
  await page.shot(`session-bypass-running-${w}x${h}.png`);
  await show('crashed');
  v = await inView();
  check(`${w}x${h}: a session that crashed, the box, the row, the foot and "Follow this thread" over the box are all on screen, and so are claude's lines, which say why: "Claude Code exited with code 3." whole, claude's lines under it, and no button on the card`, allInView(v) && v.press === true && shortCard(v, 'Claude Code exited with code 3.') && v.short.stderr && !v.short.button, v);
  await page.shot(`session-crashed-${w}x${h}.png`);
  // The same card where slk can run no session: the box takes nothing,
  // so its field and its edge go and its foot row stays.
  await show('crashed', fx('crashed', 'session').replace('data-message="start"', 'data-message=""'));
  v = await inView();
  const box = await js(`(() => { const r = document.querySelector('#session .sp-boxrow'), s = getComputedStyle(r), f = document.getElementById('session-box'); return { off: f.disabled, field: f.getClientRects().length > 0, foot: r.querySelector('.sp-boxfoot').getClientRects().length > 0, edge: s.borderTopColor, pad: s.padding }; })()`);
  check(`${w}x${h}: a session that crashed where slk can run none: its short card says why, the box under it shows no field and no edge, and its row stays`,
    shortCard(v, 'Claude Code exited with code 3.') && v.row && v.foot && box.off && !box.field && box.foot && box.edge === 'rgba(0, 0, 0, 0)' && box.pad === '0px 0px 0px 12px', { v, box });
  await show('asks');
  v = await inView();
  check(`${w}x${h}: a session that asks, the whole ask, the box, the row and the foot are all on screen`, allInView(v) && v.ask === true, v);
  await page.shot(`session-asks-${w}x${h}.png`);
}
// 760 wide, before a session: the header's button reads "Claude Code"
// whole, the thread's channel giving way first (the open row in the
// sidebar names it). After his Enter in a window 700 high, his message is
// whole in the transcript, with room over it.
await page.size(760, 700);
await fresh();
const narrowHead = await js(`(() => { ${WORDS} const b = document.querySelector('#head .ts-follow'), nm = b.querySelector('.nm'), tw = document.querySelector('#head .ts-title .tw');
  return { button: words(b), cut: nm.scrollWidth > nm.clientWidth, channel: !!tw?.getClientRects().length }; })()`);
check('760: the thread header\'s button reads "Claude Code" whole, and the header does not show the channel', narrowHead.button === 'Claude Code s' && !narrowHead.cut && !narrowHead.channel, narrowHead);
await page.key('s');
await begin(FIRST);
const narrowSent = await startShown();
check('760x700: after his Enter his message is whole in the transcript, under the head, with room over it', !!narrowSent.you && narrowSent.you.whole && narrowSent.you.gap >= 8 && narrowSent.head === 'Claude Code Starting', narrowSent);
await page.shot('session-first-message-sent-760x700.png');
// A first message of three lines there, and one slk refuses (the follow
// is back over the box, so the transcript is lower still): the bubble is
// whole with the room over it. The transcript rested at its end, which
// cut the bubble's top for the empty room under it.
await fresh();
await page.key('s');
await begin('Add a rain warning to the forecast card, above the hourly row, in the same amber as the wind advisory, and keep it off the lock screen widget until the copy is signed off');
const longSent = await startShown();
check('760x700: a first message of three lines is whole after his Enter too, with the same room over it', !!longSent.you && longSent.you.whole && longSent.you.gap === narrowSent.you?.gap && longSent.you.at[3] > 1.8 * narrowSent.you.at[3], { long: longSent.you, short: narrowSent.you });
await page.shot('session-first-message-long-760x700.png');
state.refuseStart = 'That thread is not pinned, so nothing was started.';
await fresh();
await page.key('s');
await begin(FIRST);
await until(() => js("!!document.querySelector('#session .sp-scroll .sp-unsent')"));
state.refuseStart = '';
const unsentAt = await startShown();
check('760x700: a first message slk refuses stands whole as not sent, with the same room over it', !!unsentAt.you && unsentAt.you.mark.startsWith('Not sent') && unsentAt.you.whole && unsentAt.you.gap === narrowSent.you?.gap, { unsent: unsentAt.you, short: narrowSent.you });
// Why it was not sent stands in the transcript, under the bubble, whole:
// the key line's toast is cut at this width ("That thread is…").
const whyAt = await js(`(() => { const t = document.querySelector('#session .sp-scroll'), m = t.querySelector('.sp-unsent .sp-notsent'), b = t.querySelector('.sp-unsent p').getBoundingClientRect(), r = m.getBoundingClientRect(), v = t.getBoundingClientRect();
  return { says: m.textContent, under: r.top >= b.bottom, inView: r.left >= v.left && r.right <= v.right + 0.5 && r.top >= v.top && r.bottom <= v.bottom + 0.5, cut: m.scrollWidth > m.clientWidth + 1, triangle: !!m.querySelector('svg path[d^="M8 2.4"]') }; })()`);
check('760x700: under that bubble the transcript says why, whole, after the triangle: "Not sent. That thread is not pinned, so nothing was started."',
  whyAt.says === 'Not sent. That thread is not pinned, so nothing was started.' && whyAt.under && whyAt.inView && !whyAt.cut && whyAt.triangle, whyAt);
// The box he writes in keeps its place from Enter's frame to slk's draw
// of the session that started: the line under it is one height in both.
// The session's age took a second line for the place's two words at 1440
// (the box went up 22 px): it shows whole where the folder's line has
// room for it, and is left out where it has none. The place's words
// stand where their chips' words stood.
const boxAt = () => js(`(() => { const at = (e) => { const b = e.getBoundingClientRect(); return [b.top, b.height].map((n) => Math.round(n * 10) / 10); };
  const foot = document.querySelector('#session .sp-foot'), age = foot.querySelector('.sp-age'), places = [...foot.querySelectorAll('.sp-opt b')].map((b) => Math.round(b.getBoundingClientRect().right * 10) / 10);
  let shows = null;
  if (age) { const g = document.createRange(); g.selectNodeContents(age); const t = g.getBoundingClientRect(), a = age.getBoundingClientRect();
    shows = t.top >= a.bottom - 0.5 ? 'left out' : t.left >= a.left - 0.5 && t.right <= a.right + 0.5 && t.top >= a.top - 0.5 && t.bottom <= a.bottom + 0.5 ? 'whole' : 'cut'; }
  return { box: at(${BOX}), foot: at(foot), places, age: shows }; })()`);
const boxMoves = {};
for (const [w, h] of [[1440, 900], [1100, 800], [760, 700]]) {
  await page.size(w, h);
  await fresh();
  await page.key('s');
  await begin(FIRST);
  const enters = await boxAt();
  await show('begun');
  boxMoves[`${w}x${h}`] = { enters, runs: await boxAt() };
}
check('1440, 1100 and 760: the box is where it stood in Enter\'s frame when slk draws the session that started (its top, its height, the height of the line under it), the words for where it runs and Chrome end where their chips\' words ended, and the session\'s age is whole or left out, never cut: whole at 760',
  Object.values(boxMoves).every(({ enters, runs }) => sameBox(enters.box, runs.box) && sameBox(enters.foot, runs.foot) && enters.places.length === 2 && Math.abs(enters.places[1] - runs.places[1]) <= 0.5 && Math.abs(enters.places[0] - runs.places[0]) <= 3 && runs.age !== 'cut' && runs.age !== null)
  && boxMoves['760x700'].runs.age === 'whole', boxMoves);
// 1100 wide has the narrowest panel: the box's sentence while it starts
// is whole there (a longer one was cut before "once it runs").
await page.size(1100, 800);
await fresh();
await page.key('s');
await begin(FIRST);
const says1100 = await js(`(() => { const f = ${BOX}; return { shown: f.placeholder, whole: f.title }; })()`);
check('1100: while it starts the box shows its sentence whole', says1100.shown === STARTING && says1100.whole === STARTING, says1100);
await fresh();
await page.size(1440, 900);
// The same card in a tall window is whole: why in its first line, then
// claude's stderr, and no button: slk cannot continue it, his message
// starts a new one, and the follow is over the box. The head's word is
// "Stopped".
await show('crashed');
const tall = await js(`(() => { const c = document.querySelector('#session .sp-stopped'), t = (sel) => c.querySelector(sel)?.textContent.trim() ?? null;
  return { short: c.classList.contains('sp-short'), why: t('.sp-why'), stderr: c.querySelector('.sp-stderr')?.getClientRects().length ? t('.sp-stderr') : null, button: t('.sp-btn'), head: document.querySelector('#session .sp-head .st').textContent.trim(),
    follow: [...document.querySelectorAll('#session .sp-cardslot > .sp-actions .sp-btn')].filter((b) => b.getClientRects().length).map((b) => b.textContent.trim()), under: c.getBoundingClientRect().bottom <= (document.querySelector('#session .sp-cardslot > .sp-actions')?.getBoundingClientRect().top ?? -1) + 0.5 }; })()`);
check('1440x900: a crashed session\'s card is whole: "Claude Code exited with code 3." and nothing after it in its first line, claude\'s stderr, and no button; Follow this thread is under it, over the box', !tall.short && tall.why === 'Claude Code exited with code 3.' && tall.stderr === 'fake: something broke <here>\nfake: second line' && tall.button === null && tall.head === 'Stopped'
  && tall.follow.length === 1 && tall.follow[0].startsWith('Follow this thread') && tall.under, tall);
await page.shot('session-crashed-1440.png');
// A crash is no stop of his: its card's line has the amber triangle of
// what needs him, and so has the head's word. The triangle is all of the
// card that is amber: its words are in the card's ink, on one line,
// claude's lines under them across the card (a class that also styles a
// failure's words in a line made it a row of three columns, its words
// amber and wrapped).
const crashedLine = await js(`(() => { const c = document.querySelector('#session .sp-stopped'), why = c.querySelector('.sp-why'), i = why.querySelector('svg.i'), probe = document.createElement('span');
  probe.style.color = 'var(--pn-amber)'; c.append(probe); const amber = getComputedStyle(probe).color; probe.remove();
  const cr = c.getBoundingClientRect(), kids = [...c.children].map((k) => k.getBoundingClientRect()), head = document.querySelector('#session .sp-head .st');
  return { triangle: i.innerHTML.includes('M8 2.4 14.2 13H1.8z'), amber: getComputedStyle(i).color === amber, parts: c.children.length, wordsAmber: getComputedStyle(why.querySelector('b')).color === amber, lines: why.querySelector('b').getClientRects().length,
    under: kids.every((k, n) => !n || k.top >= kids[n - 1].bottom - 0.5), wide: kids.every((k) => k.width > cr.width * 0.8), head: { tone: head.dataset.tone, triangle: head.innerHTML.includes('M8 2.4 14.2 13H1.8z'), amber: getComputedStyle(head).color === amber } }; })()`);
check('a session that crashed has the amber triangle on its card\'s line and before "Stopped" in the head, which is amber too', crashedLine.triangle && crashedLine.amber && crashedLine.head.tone === 'amber' && crashedLine.head.triangle && crashedLine.head.amber, crashedLine);
check('the crashed card\'s words are not amber and stand on one line, claude\'s lines under them across the card', crashedLine.parts === 2 && crashedLine.under && crashedLine.wide && !crashedLine.wordsAmber && crashedLine.lines === 1, crashedLine);
// One he ended has no card, with the follow over the box (stopped) or
// with none (stopped-plain): the transcript's last line says he stopped
// it, a quiet line as slk's own words there are, and the head's word has
// the grey square.
const endedLine = {};
for (const st of ['stopped', 'stopped-plain']) {
  await show(st);
  endedLine[st] = await js(`(() => { const slot = document.querySelector('#session .sp-cardslot'), last = [...document.querySelectorAll('#session .sp-scroll .sp-info')].at(-1), head = document.querySelector('#session .sp-head .st');
    const info = [...document.querySelectorAll('#session .sp-scroll .sp-info:not(.sp-ended)')][0];
    return { card: !!slot.querySelector('.sp-stopped'), slot: Math.round(slot.getBoundingClientRect().height), follow: !!slot.querySelector('.sp-actions .sp-btn')?.getClientRects().length, last: last?.textContent.trim() ?? null, ended: !!last?.classList.contains('sp-ended'),
      seen: !!last && last.getBoundingClientRect().bottom <= document.querySelector('#session .sp-scroll').getBoundingClientRect().bottom + 0.5, quiet: !info || getComputedStyle(last).color === getComputedStyle(info).color, tone: head.dataset.tone, square: head.innerHTML.includes('<rect') }; })()`);
}
check('a session he stopped has no card: the transcript ends with the quiet line "Stopped by you.", on screen, the head\'s word grey with the square; the follow is over the box where the thread can be followed, and nothing is there where it cannot',
  ['stopped', 'stopped-plain'].every((st) => !endedLine[st].card && endedLine[st].last === 'Stopped by you.' && endedLine[st].ended && endedLine[st].seen && endedLine[st].quiet && endedLine[st].tone === 'grey' && endedLine[st].square)
  && endedLine.stopped.follow && !endedLine['stopped-plain'].follow && endedLine['stopped-plain'].slot === 0, endedLine);
await page.shot('session-stopped-plain-1440.png');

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
// Where the thread can be followed and no session runs, Tab's hint
// stands after the options' keys: m and p are the only sign of the mode
// while it is the default, which has no chip, so they give way after it.
const FOLLOW = ['Tab', 'To Follow this thread'];
const START = ['m p W b', 'Model, mode, where, Chrome'], HIDE = ['s', 'Hide'], RUNS = [['X', 'End session'], ['m p', 'Model, mode'], HIDE], ESC = ['Esc', 'Back to the thread'], LAST = [['j k', 'Scroll'], ESC];
// Before a session the transcript is empty: there is nothing to scroll,
// and the line offers no "j k Scroll".
const LINES = {
  'before a start': [['i', 'Write'], START, FOLLOW, HIDE, ESC],
  following: [['i', 'Write'], ...RUNS, ...LAST],
  working: [['i', 'Write'], ['x', 'Interrupt'], ...RUNS, ...LAST],
  asks: [['y', 'Allow'], ['n', 'Deny'], ['i', 'Write'], ...RUNS, ...LAST],
  'bypass-stored': [['i', 'Write'], ['c', 'Continue'], ['m p', 'Model, mode'], HIDE, ...LAST],
  stopped: [['i', 'Write'], START, FOLLOW, HIDE, ...LAST],
};
// escRight is the "Esc Sidebar" hint at the line's right, before All
// keys: whether it shows.
const escRight = () => js("!!document.querySelector('#keyline .ts-esc')?.getClientRects().length");
const got = {}, twoEsc = [];
for (const [w, h] of [[1600, 900], [1440, 900], [1200, 900], [960, 520], [760, 900]]) {
  await page.size(w, h);
  for (const st of Object.keys(LINES)) {
    if (st === 'before a start') await before('prestart');
    else {
      await show(st);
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
  const wide = got[st]['1600x900'].line.map((x) => [x.keys, x.word]);
  // At each width the line is the first hints of the full line, each
  // with its keys and its words.
  const cutOf = (o, n) => fullOf(o).slice(0, n);
  const whole = Object.values(got[st]).every(({ line: l, o }) => l.length > 0 && JSON.stringify(l.map((x) => [x.keys, x.word])) === JSON.stringify(cutOf(o, l.length)));
  const shown = Object.fromEntries(Object.entries(got[st]).map(([size, { line: l, o }]) => [size, { o, line: l.map((x) => `${x.keys} ${x.word}`.trim()) }]));
  // 1600 has room for every hint beside "Ctrl+K Actions" at the line's
  // right.
  check(`${st}: the key line names ${keys.map(([k]) => k).join(', ')} with every word at 1600, and o before Scroll where a fold is in view; at 1440, 1200, 960x520 and 760 a line too narrow drops hints whole from its end, Esc first, never a hint's words alone`,
    JSON.stringify(wide) === JSON.stringify(fullOf(got[st]['1600x900'].o)) && whole, { wide, shown });
}
// In the box before a session the way out is the line's last to go: Esc
// stands before Shift+Tab, the follow's hint, so the line at 760 keeps
// "Esc Stop writing" and drops the follow's.
const boxLine = {};
for (const w of [1600, 760]) {
  await page.size(w, 900);
  await before('prestart');
  await page.key('i');
  await until(() => js(`document.activeElement === ${BOX}`));
  await sleep(150);
  boxLine[w] = (await line()).map((x) => `${x.keys} ${x.word}`);
}
check('in the box before a session the key line names Send, New line, then "Esc Stop writing", then "Shift+Tab To Follow this thread", its last: at 760, with no room for both, Esc stays and the follow\'s hint goes',
  JSON.stringify(boxLine[1600].slice(-2)) === JSON.stringify(['Esc Stop writing', 'Shift+Tab To Follow this thread']) && boxLine[760].at(-1) === 'Esc Stop writing' && boxLine[760].length === boxLine[1600].length - 1, boxLine);
check('at 1440 the key line names "o Open" where the transcript shows a fold (following, stopped) and no o where it holds none (working, asks, before a start)',
  ['following', 'stopped'].every((st) => got[st]['1440x900'].o === 'Open') && ['working', 'asks', 'before a start'].every((st) => got[st]['1440x900'].o === ''),
  Object.fromEntries(Object.entries(got).map(([st, g]) => [st, g['1440x900'].o])));
check('with the keys in the panel the line has one Esc, its own "Back to the thread": "Esc Sidebar" is not at its right, in any of those states at any of those sizes', !twoEsc.length, twoEsc);
await page.size(1440, 900);
// Esc from the panel goes to the thread, where "Esc Sidebar" shows
// again; Esc from there goes to the sidebar. In the panel's box the
// line's one Esc is "Stop writing".
await show('following');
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
await toThread();
await page.key('s');
await until(() => js(rowDrawn));
await outOfBox();
r = await row();
await page.key('m');
named = await names();
check('with no list from Claude Code the button and the menu read as the plain names, no version guessed',
  /^Opus( \w+)?$/.test(r[0]) && JSON.stringify(named) === JSON.stringify(['Default', 'Opus', 'Sonnet', 'Haiku', 'Fable']), { r, named });
await page.shot('session-options-model-unnamed-menu.png');
await page.key('Escape');
await afterMenu();
for (const w of [760, 1440]) {
  await page.size(w, 900);
  await show('stopped');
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
// The model's chip (with its effort) is on one line with Send, at the
// box's right end; the mode in these, Auto, has no chip (a stopped session's box has Send too:
// his message starts a session there);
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
    check(`${st} ${w}: the model's chip with its effort and Send on one line at the box's right end; under the box the folder, then where it runs and Chrome together on its line or on the next, nothing outside the panel`,
      lay.row.length === 2 && new Set(lay.row).size === 1 && lay.order && lay.end <= 14 && lay.effort && lay.foot.length === 3 && lay.foot[1] === lay.foot[2] && lay.foot[0] <= lay.foot[1] && lay.under && lay.inside, lay);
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
await toThread();
await page.key('s');
await until(() => js(rowDrawn));
await outOfBox();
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
// A session he ended that ran without Chrome, on a Mac that has it: the
// row is the session's own and says Off, set at start, which c and his
// message continue it with. The new session he may start in its place
// has the thread's own choice, On. Each sends what its row says.
await show('ended-chrome-differs');
await intoPanel();
r = await row();
fixed = await setAt();
check('a session he ended that ran without Chrome: the row is its own, with no "Next session": Chrome Off, set at start', !r.includes('Next session') && r.includes('Chrome Off') && setOnce(fixed) && fixed.titles.includes('Chrome is set at start'), { r, fixed });
await page.shot('session-options-chrome-continue-differs.png');
await untilRowStill();
await untilSendStill();
from = s.posts.length;
await page.key('c');
await sleep(250);
sent = posts(from).filter((p) => p.type === 'continue-session');
check('c continues it without Chrome, as its row said', sent.length === 1 && targetAnd(sent[0], 'shown') && sent[0].shown === 'opus/high/auto/folder/off', sent);
await show('ended-chrome-differs');
await intoPanel();
await asNew();
r = await row();
from = s.posts.length;
await page.type('Start over');
await untilRowStill();
await untilSendStill();
await page.key('Enter');
await sleep(250);
sent = posts(from).filter((p) => p.type === 'start-session');
check('the new session in its place shows Chrome On, the thread\'s own choice, and his message there starts one with Chrome', r.includes('Chrome On') && sent.length === 1 && targetAnd(sent[0], 'shown', 'text') && sent[0].shown === 'opus/high/auto/folder/on', { r, sent });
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
const pickerCloses = page.whenTrue(`!${menuIsOpen}`);
await page.key('Escape');
await page.key('X', { unseen: true, at: after(await pickerCloses, 20) });
await sleep(200);
const closedX = posts(from).filter((p) => p.type === 'stop-session');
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
  await toThread();
  if (!(await panelShows())) await page.key('s');
  await until(() => js(rowDrawn));
  await outOfBox();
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
  return { says: [...c.children].filter((e) => e.getClientRects().length && !e.matches('.sp-mode')).map((e) => (e.matches('.sp-oi, .sp-ox') ? getComputedStyle(e, '::before').content.replace(/"|none/g, '') : '') + e.textContent), end: its.map((i) => getComputedStyle(i, '::after').display),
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
  r[0] === 'Fable 5.2 High' && !(await fastBtn()) && JSON.stringify(ls.labels) === JSON.stringify(['Model', 'Effort', 'Speed']) && ls.beside && ls.foot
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
  atSpeed && sent.length === 1 && sent[0].type === 'set-session-option' && sent[0].option === 'fast' && sent[0].value === 'on' && targetAnd(sent[0], 'option', 'value', 'for') && sent[0].for === nowFor() && !(await menu()).open, { m, sent });

await prestartOf('fast-on');
r = await row();
let fb = await fastBtn();
check('with Fast chosen the chip says it after the model and the effort, in a word with a bolt: Fable 5.2 High Fast', r[0] === 'Fable 5.2 High Fast' && fb?.text === 'Fast' && fb.bolt, { r, fb });
await page.shot('session-options-fast-on.png');
await page.key('m');
m = await menu();
spd = await speed();
const fastRowHeight = spd.height;
check('its picker shows Fast chosen in the speed\'s row: the check is before Fast, and what Fast costs is one whole line', JSON.stringify(m.items.slice(9)) === JSON.stringify(['fast:off', 'fast:on*']) && JSON.stringify(spd.says.slice(1, 3)) === JSON.stringify(['Standard', '✓Fast']) && !spd.cutLine, { m, spd });
await page.shot('session-options-fast-on-menu.png');
await page.key('Escape');
await afterMenu();
from = s.posts.length;
await begin();
sent = starts(from);
check('his first message with Fast chosen names it in what the row showed (…/fast), which slk starts with only if it is still the thread\'s', sent.length === 1 && sent[0].shown === 'fable/high/auto/folder/on/fast' && targetAnd(sent[0], 'shown', 'text'), sent);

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
  note === 'Fast mode is off: Opus 5.6 has none.' && r[0] === 'Opus 5.6 High' && JSON.stringify(ls.labels) === JSON.stringify(['Model', 'Effort', 'Speed']) && ls.foot && JSON.stringify(spd.says) === JSON.stringify(['Speed', '✓Standard', 'Fast', 'This model has no fast mode.']) && spd.one && JSON.stringify(spd.off) === JSON.stringify(['no item true dim default', 'no item true dim default']) && !spd.cutLine && spd.height === fastRowHeight && !m.items.some((i) => i.startsWith('fast:')), { note, r, ls, spd, fastRowHeight });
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
  const onEffort = await js("document.querySelector('.sp-menu .sp-oi.at')?.dataset.option || ''");
  const keys = (await line()).map((x) => `${x.keys} ${x.word}`);
  await page.key('ArrowRight');
  const stays = await js("document.querySelector('.sp-menu .sp-oi.at')?.dataset.option || ''");
  const inList = (await line()).map((x) => `${x.keys} ${x.word}`);
  check(`a running session whose claude says "${word || 'Standard'}": the chip says Fable 5.2 High${word ? ' ' + word + ', with the bolt' : ' and names no speed'}, and its picker's speed row says ${word || 'Standard'} · set at start, ${why ? `with "${why}" under it, ` : ''}which the keyboard does not reach (it opens on the model, Fable 5.2; → goes to the effort, where the key line says Model, effort or mode, and → again goes past the speed to the mode's list, where it says Move, Choose and Back)`,
    r[0] === `Fable 5.2 High${word ? ' ' + word : ''}` && (word ? fb?.text === word && fb.bolt : !fb) && JSON.stringify(ls.labels) === JSON.stringify(['Model', 'Effort', 'Speed']) && ls.foot
    && sp?.name === (word || 'Standard') && sp.says === 'set at start' && sp.why === why && sp.bolt === !!word && sp.items === 0 && sp.rows === 1 && opens === 'model:default*' && onEffort === 'effort' && keys.includes('← → Model, effort or mode') && stays === 'mode' && same(inList, ['← → Move', '↵ Choose', 'Esc Back']), { r, fb, ls, sp, opens, onEffort, keys, stays, inList });
  await page.key('Escape');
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
      if (await prestartShows()) await page.asReader(`(slk.session.toggle(${JSON.stringify(OPEN)}), true)`);
      await show(state_);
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
  md = await modes();
  ft = await footAt();
  const modeFits = (await whole()) && !!ft.list && ft.list.inside;
  await page.shot(`session-short-mode-menu-${w}x${h}.png`);
  await page.key('Escape');
  await afterMenu();
  check(`${w}x${h}: m opens the model's picker with its three parts and p the same picker with the mode's list, Bypass permissions last, each whole inside the window and the list whole inside the picker`,
    JSON.stringify(ls.labels) === JSON.stringify(['Model', 'Effort', 'Speed']) && modelFits && md.shows && md.items.at(-1) === 'bypassPermissions' && modeFits, { ls, modelFits, md, ft, modeFits });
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
// Each menu of the panel, over each thing the panel shows over its box
// (the follow before a session and beside a stopped one, a crashed
// session's card, one with Continue and the warning, an ask), at four
// sizes: a popover 6 px over its chip, inside the window and the panel,
// under the thread's header. Where and Chrome have no menu while a
// session runs or beside one his message continues: set at start.
const badly = [];
// cutsButtons: the card's buttons the open menu lies over, in part or
// whole. Where's and Chrome's menus are short: in a window of the usual
// height they lie clear of the card's buttons (a menu's edge through a
// button reads as a broken button).
const cutsButtons = () => js(`(() => { const m = document.querySelector('.sp-menu').getBoundingClientRect(); return [...document.querySelectorAll('#session .sp-cardslot button')].filter((b) => b.getClientRects().length).map((b) => [b.textContent, b.getBoundingClientRect()]).filter(([, b]) => b.left < m.right && m.left < b.right && b.top < m.bottom && m.top < b.bottom).map(([t]) => t); })()`);
const cutButtons = [];
let small = 0;
let overCard = 0;
for (const [w, h] of [[1440, 900], [1200, 900], [760, 900], [960, 520]]) {
  await page.size(w, h);
  for (const st of ['prestart', 'stopped', 'crashed-bypass', 'crashed', 'asks']) {
    if (st === 'prestart') await prestartOf(st);
    else {
      await show(st);
      await intoPanel();
    }
    for (const k of st === 'asks' || st === 'crashed-bypass' ? ['m', 'p'] : ['m', 'p', 'W', 'b']) {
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
check(`each of the panel's menus (m, p, W, b), before a session, beside one he stopped, over the card of one that crashed in Bypass permissions and can continue (m and p: the rest is set at start), of a crashed one and of an ask, at 1440, 1200, 760 and 960x520 (${overCard} menus): each is 6 px over its chip, inside the window and the panel, under the thread's header, and the box under it shows no hint`,
  overCard === 64 && !badly.length, { overCard, badly });
check(`Where's and Chrome's menus in each of those that has them, at 1440, 1200 and 760 (${small} menus), lie clear of the buttons over the box: no menu's edge runs through one`, small === 18 && !cutButtons.length, { small, cutButtons });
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
// page-test: areas=session
