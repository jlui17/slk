// The Claude Code panel's options row (session.js, sessionoptions.go;
// docs/fork.md, "The session's options"), in the t3 look at 1440 px:
// under the box, the model, effort, permission mode and place the
// session runs with, in words ("Next session" and the thread's choice
// once it stopped; where it runs fixed while it runs, with its worktree's
// name). m, e, p and w in the panel open each option's menu, a layer
// that takes the cursor; j, k, Enter, a click and Esc work in it. A
// choice acts only on an item that has held still, so a key as the menu
// opens or as slk draws it again changed chooses nothing; a key typed in
// the box opens nothing; a key in a menu answers no ask; a name the page
// does not offer (bypassPermissions) is never sent. The parts are
// fixture/session (internal/ui's TestSessionPageFixtures). Every name is
// invented.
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

const state = { name: 'following', session: null, outcomes: [], refuseRead: '' };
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
        state.name = 'prestart';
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
// row is the options row as the reader reads it, button by button.
const row = () => js(`[...document.querySelectorAll('#session .sp-opts .sp-next, #session .sp-opts .sp-opt')].filter((e) => e.getClientRects().length).map((e) => [...e.childNodes].map((n) => n.textContent.trim()).filter(Boolean).join(' '))`);
// menu is the open menu: its option, items with the checked one marked
// and the keyboard's, whether it is the top layer and has the cursor.
const menu = () => js(`(() => { const m = document.querySelector('.sp-menu'); return { open: !m.hidden && !!m.getClientRects().length, top: slk.top()?.name || '', cursor: document.activeElement === m || m.contains(document.activeElement),
  label: m.querySelector('.sp-ml')?.textContent || '', items: [...m.querySelectorAll('.sp-oi')].map((i) => i.dataset.value + (i.getAttribute('aria-checked') === 'true' ? '*' : '') + (i.classList.contains('at') ? '<' : '')) }; })()`);
const toasts = () => js("[...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | ')");
// untilItemStill waits, on the page's clock, until a key on the
// keyboard's item would act (slk.keyStill), as a reader who reads the
// menu first.
const untilItemStill = () => until(() => js("(() => { const i = document.querySelector('.sp-menu .sp-oi.at'); return !!i && slk.keyStill(i, performance.now()); })()"));
// afterMenu waits, on the page's clock, until a key would act again
// after a menu's choice or close (session.js ignores the panel's keys for
// the press's 400 ms after one), as a reader who looks first.
const afterMenu = async () => { const t = await js('performance.now()'); await until(() => js(`performance.now() - ${t} > 420`)); };

if (look !== 't3') {
  check('the slk look draws no session panel, so no options row', !(await js("!!document.querySelector('#session')?.getClientRects().length")));
  done();
}

// ---------- The row says what the session runs with ----------
await page.asReader("slk.pinned.view('thread')");
await show('options');
await intoPanel();
let r = await row();
check('a running session: the row shows what it runs with, from the host and Claude Code (fake-sonnet, Low, Accept edits), each with its noun and key',
  JSON.stringify(r) === JSON.stringify(['Model fake-sonnet m', 'Effort Low e', 'Mode Accept edits p', 'Where In the folder set at start w', 'Chrome Off set at start b']), r);
await page.shot('session-options-running.png');

await show('stopped');
r = await row();
check('a stopped session: the row says Next session and shows the thread\'s choice (Opus, High, Auto)',
  JSON.stringify(r) === JSON.stringify(['Next session', 'Model Opus m', 'Effort High e', 'Mode Auto p', 'Where In the folder w', 'Chrome On b']), r);
await page.shot('session-options-stopped.png');
// Where, once it stopped: w opens its menu; a new worktree is chosen.
await intoPanel();
let from = s.posts.length;
await page.key('w');
let m = await menu();
check('w on a stopped session opens Where: In the folder (chosen) or In a new worktree', m.open && m.label === 'Where' && JSON.stringify(m.items) === JSON.stringify(['folder*<', 'worktree'])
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
check('a session in a worktree: the row says Where Worktree slack-<channel>-<ts>, set at start, and the foot names its folder',
  /^Where Worktree slack-[a-z0-9]+-[0-9]+ set at start w$/.test(r[3] || '') && foot.includes('/.claude/worktrees/slack-'), { r, foot });
from = s.posts.length;
await page.key('w');
await sleep(150);
check('w while it runs opens nothing, sends nothing and says where is set when a session starts', !(await menu()).open && !posts(from).length && (await toasts()).includes('set when a session starts'), await toasts());
await page.shot('session-options-worktree.png');

await show('following');
await intoPanel();
r = await row();
check('the row at rest: Model fake-model, Effort Default, Mode Auto, Where In the folder (set at start)', JSON.stringify(r) === JSON.stringify(['Model fake-model m', 'Effort Default e', 'Mode Auto p', 'Where In the folder set at start w', 'Chrome Off set at start b']), r);
await page.shot('session-options-rest.png');

// ---------- m opens the model menu; Enter as it opens chooses nothing ----------
from = s.posts.length;
await page.key('m');
m = await menu();
check('m in the panel opens the model menu as the top layer, with the cursor, the keyboard on the thread\'s choice (opus)',
  m.open && m.top === 'session-option' && m.cursor && m.label === 'Model' && JSON.stringify(m.items) === JSON.stringify(['default', 'opus*<', 'sonnet', 'haiku', 'fable']), m);
await page.key('Enter', { unseen: true });
await sleep(150);
check('Enter as the menu opens chooses nothing and says why', !posts(from).length && (await toasts()).includes('The menu just opened') && (await menu()).open, { sent: posts(from), toasts: await toasts() });
await page.shot('session-options-model-menu.png');
await untilItemStill();
await page.key('j');
await page.key('Enter');
await afterMenu();
await sleep(250);
sent = posts(from);
check('j then Enter, once the menu held still, sends set-session-option: the Target, the option and the name, nothing else; the menu closes',
  sent.length === 1 && sent[0].type === 'set-session-option' && sent[0].option === 'model' && sent[0].value === 'sonnet' && targetAnd(sent[0], 'option', 'value') && !(await menu()).open, sent);

// ---------- e and Esc ----------
await page.key('e');
m = await menu();
check('e opens the effort menu: Default, Low, Medium, High, Extra high, Max', m.open && m.label === 'Effort' && JSON.stringify(m.items) === JSON.stringify(['default', 'low', 'medium', 'high*<', 'xhigh', 'max']), m);
await page.shot('session-options-effort-menu.png');
await page.key('Escape');
await afterMenu();
check('Esc closes it, and the keys stay in the panel', !(await menu()).open && (await js('slk.session.active()')), await menu());

// ---------- p and a click ----------
from = s.posts.length;
await page.key('p');
m = await menu();
check('p opens the permission mode menu: default, acceptEdits, plan, auto, and no bypassPermissions', m.open && m.label === 'Mode' && JSON.stringify(m.items) === JSON.stringify(['default', 'acceptEdits', 'plan', 'auto*<']), m);
await page.shot('session-options-mode-menu.png');
const words = await js("[...document.querySelectorAll('.sp-menu .sp-oi .sp-oil')].map((i) => i.textContent)");
check('the mode menu names each mode in words', JSON.stringify(words) === JSON.stringify(['Ask first', 'Accept edits', 'Plan', 'Auto']), words);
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
const held = await js('!!slk.holding()');
await page.key('Enter', { unseen: true });
await sleep(150);
check('slk drawing the same part again keeps the menu\'s items; drawing it with the choice moved makes the keyboard\'s item new (the page holds the keys: "slk moved on its own"), and Enter then chooses nothing',
  kept && same && redrawn && held && !posts(from).length, { kept, same, redrawn, held, sent: posts(from) });
await page.endHold();
await page.key('Escape');
await afterMenu();
state.session = null;
s.push('session');
await sleep(250);

// ---------- Keys typed in the box open nothing ----------
from = s.posts.length;
await page.key('i');
await page.type('mepw');
const typed = await js("document.getElementById('session-box').value");
check('m, e, p and w typed in the box are text: no menu opens, nothing is sent', typed === 'mepw' && !(await menu()).open && !posts(from).length, { typed, sent: posts(from) });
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
  .replace('data-option="mode" data-value="plan"', 'data-option="mode" data-value="bypassPermissions"')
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
check('a part that draws bypassPermissions, or a model with a flag in it, gets nothing sent: the page sends only the names it offers',
  at === 'bypassPermissions' && at2 === 'opus --permission-mode bypassPermissions' && !posts(from).length, { at, at2, sent: posts(from) });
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
check('s on it shows the panel with the keys in it: "No session yet", nothing runs, the row of the thread\'s options and Start; it asks slk for the options (the Target only) and starts nothing',
  pre.head.includes('No session yet') && pre.talk.startsWith('Nothing runs for this thread yet') && pre.card.startsWith('No session yet. It starts with the options below.') && pre.keys && pre.box
  && JSON.stringify(r) === JSON.stringify(['Next session', 'Model Opus m', 'Effort High e', 'Mode Auto p', 'Where In the folder w', 'Chrome On b'])
  && sent.length === 1 && sent[0].type === 'read-session-options' && targetAnd(sent[0]), { pre, r, sent });
await page.shot('session-prestart-1440.png');

await fresh();
from = s.posts.length;
await page.key('s');
await page.key('s', { unseen: true });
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
  .replace('<span class="sp-on">Model</span> <b>Opus</b>', '<span class="sp-on">Model</span> <b>Fable</b>');
const rowChanged = js("new Promise((ok) => { const t0 = performance.now(); const tick = () => { if ((document.querySelector('#session .sp-opt[data-option=\"model\"] b')?.textContent || '') === 'Fable') return ok(true); if (performance.now() - t0 > 3000) return ok(false); requestAnimationFrame(tick); }; tick(); })");
state.session = changed;
s.push('session');
const rowRedrawn = await rowChanged;
await page.key('s', { unseen: true });
await sleep(200);
const rowEarly = posts(from).filter((p) => p.type === 'start-session');
await until(() => js("[...document.querySelectorAll('#session .sp-opt')].every((o) => slk.keyStill(o, performance.now()))"));
await page.key('s');
await sleep(250);
sent = posts(from).filter((p) => p.type === 'start-session');
check('the row drawn again changed: s just then starts nothing and says the options changed; s once it held still starts with the new row',
  rowRedrawn && !rowEarly.length && (await toasts()).includes('The options just changed') && sent.length === 1 && sent[0].shown === 'fable/high/auto/folder/on', { rowRedrawn, rowEarly, sent });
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
await until(() => js(`!!${startBtn}`));
from = s.posts.length;
await page.key('w');
await page.shot('session-prestart-where-menu.png');
await untilItemStill();
await page.key('j');
await page.key('Enter');
await page.key('Enter', { unseen: true });
await page.key('s', { unseen: true });
await sleep(300);
sent = posts(from);
check('before a start, w chooses where it runs; a second Enter or an s typed right after the choice starts nothing',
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

// ---------- The row at three widths ----------
// The model, the effort and the mode stay on one line; Where comes last,
// on the same line when there is room, else alone on the next.
for (const st of ['stopped', 'following']) {
  for (const w of [1200, 1440, 1600]) {
    await page.size(w, 900);
    await show(st);
    const lay = await js(`(() => { const bs = [...document.querySelectorAll('#session .sp-opts .sp-opt')].map((b) => b.getBoundingClientRect()); const p = document.getElementById('session').getBoundingClientRect(); return { tops: bs.map((r) => Math.round(r.top)), inside: bs.every((r) => r.left >= p.left && r.right <= p.right + 0.5) }; })()`);
    const [a, b, c, d] = lay.tops;
    // A panel under 520 px (1200 here) wraps option by option, each whole.
    check(`${st} ${w}: Model, Effort and Mode in order${w > 1200 ? ' on one line' : ''}, Where after them, nothing outside the panel`, (w <= 1200 || (a === b && b === c)) && a <= b && b <= c && d >= c && lay.inside, lay);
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
check('b on a stopped session opens Chrome: On (chosen) or Off', m.open && m.label === 'Chrome' && JSON.stringify(m.items) === JSON.stringify(['on*<', 'off']), m);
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
check('on a Mac without Claude in Chrome the row says "Chrome not available on this machine", and b opens nothing and says why',
  r.includes('Chrome not available on this machine b') && !(await menu()).open && !posts(from).some((p) => p.type === 'set-session-option') && (await toasts()).includes('not set up on this Mac'), { r, toasts: await toasts() });
await page.shot('session-options-chrome-not-available.png');
await show('following');
await intoPanel();
from = s.posts.length;
await page.key('b');
await sleep(150);
check('while a session runs, b opens nothing and says Chrome is set when a session starts', !(await menu()).open && !posts(from).length && (await toasts()).includes('Chrome: set when a session starts'), await toasts());
await page.shot('session-options-chrome-off.png');

// ---------- A key typed right after a menu's choice acts nowhere ----------
// X (Stop) pressed just after Enter chose a model was typed fast after
// the choice: it stops nothing. Once the quiet time passed, it does.
await show('following');
await intoPanel();
await page.key('m');
await untilItemStill();
from = s.posts.length;
await page.key('j');
await page.key('Enter');
await page.key('X', { unseen: true });
await sleep(200);
const fastX = posts(from).filter((p) => p.type === 'stop-session');
await afterMenu();
await page.key('X');
await sleep(250);
const slowX = posts(from).filter((p) => p.type === 'stop-session');
check('X typed right after a menu choice stops nothing; X after the quiet time stops the session', !fastX.length && slowX.length === 1, { fastX, slowX });

// ---------- A key meant for the panel after it went ----------
// slk draws no session for the thread with the keys in the panel: m, e,
// p and w then post nothing (e would settle the thread, w snooze it),
// and the keys hold, saying slk moved.
for (const k of ['m', 'e', 'p', 'w']) {
  await show('following');
  await intoPanel();
  state.session = fx('following', 'session').replace(`data-thread="${OPEN}"`, `data-thread="${CH}/1.000999"`);
  s.push('session');
  await until(async () => !(await panelShows()));
  from = s.posts.length;
  await page.key(k, { unseen: true });
  await sleep(250);
  const gone = { sent: s.posts.slice(from).map((p) => p.type), held: await js('slk.holding()') };
  check(`${k} meant for the panel after slk took it away posts nothing, and the keys hold`, !gone.sent.length && gone.held, gone);
  await page.endHold();
  state.session = null;
}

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

done();
