// The list of the rules that fold messages here (foldlist.js): a press
// on the count in a thread's header opens it under the count. It is one
// list in the order of his rules: a row's box says whether its rule is
// on, a press on the row or Enter turns the rule off or on wherever it
// reaches and says how far, its button "Show here" (o) shows or folds
// the rule's messages in this thread alone, and K, J and a drag move
// the rule among his rules. The
// thread and the rules are the ones slk draws for the lists' story
// (internal/gui, TestFoldListFixtures); foldlists/story.mjs is the
// stub's slk. Run on lib.mjs's stub and headless Chrome; every person
// and message is invented.
//
//   node tools/pagetest/foldlist.mjs   (tools/page-test.sh runs every check)
import { browser, check, done, sleep } from './lib.mjs';
import { story, REVIEW, DEPLOY, CHECKS, STANDUP, HARBOR } from './foldlists/story.mjs';
import { dragging } from './foldlists/drag.mjs';

const { s, model, show, sent, hold, release, rename } = await story('story');
const page = await browser({ width: 1440, height: 820 });
const { js } = page;
await page.open(s.url);

const until = async (fn, ms = 6000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
// load has slk show scene and loads the page again.
async function load(scene) {
  show(scene);
  await page.open(s.url);
  await until(() => js("!!document.querySelector('#thread article.msg')"));
  await sleep(200);
}
const hints = () => js("[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim())");
const top = () => js("slk.top()?.name || ''");
// chip is the header's count: its words, the word beside it ('' when
// there is none), their titles, and whether it says its list is open.
const chip = () => js(`(() => {
  const c = document.querySelector('#head .fm-chip');
  if (!c || !c.getClientRects().length) return null;
  const part = c.querySelector('.fm-part'), all = c.querySelector('.fm-all');
  return { count: c.querySelector('.fm-count').textContent, word: all.hidden ? '' : all.textContent, title: part.title, wordTitle: all.title, open: part.getAttribute('aria-expanded'), tag: part.tagName };
})()`);
// list is the open list as it reads, null while it is closed: a row is
// its box ('[x]' checked, '[ ]' empty), its name, what it does here and
// how far it reaches, and anything else the list holds is '-- ' and its
// words; at is the stop the cursor is on and buttons what that row
// offers.
const list = () => js(`(() => {
  const p = document.getElementById('fold-list');
  if (!p || p.hidden) return null;
  const vis = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const said = p.querySelector('.fl-head .fm-said');
  return {
    title: p.querySelector('.fl-title').textContent,
    said: vis(said) ? said.querySelector('.fm-said-words').textContent + (said.querySelector('.fm-said-undo') ? ' | ' + said.querySelector('.fm-said-undo').textContent : '') : '',
    rows: [...p.querySelector('.fl-list').children].map((e) => (!e.matches('.fl-row') ? '-- ' + e.textContent
      : [e.querySelector('.fl-box.on') ? '[x]' : '[ ]', e.querySelector('.fl-name').textContent, e.querySelector('.fl-n').textContent, vis(e.querySelector('.fl-reach')) ? e.querySelector('.fl-reach').textContent : ''].filter(Boolean).join(' '))),
    at: p.querySelector('.at')?.dataset.stop || '',
    lit: p.querySelectorAll('.at').length,
    buttons: [...p.querySelectorAll('.fl-btn')].filter(vis).map((b) => b.textContent).join(' | '),
    checked: [...p.querySelectorAll('.fl-row .fl-main')].map((b) => b.getAttribute('role') + ' ' + b.getAttribute('aria-checked')).join(' | '),
    none: vis(p.querySelector('.fl-none')) ? p.querySelector('.fl-none').textContent : '',
    items: [...p.querySelectorAll('.fl-item')].filter(vis).map((e) => e.textContent).join(' | '),
  };
})()`);
const opens = () => until(list);
// rows is what the thread shows, top to bottom: 'run', 'line' or 'msg',
// with its sender.
const rows = () => js(`[...document.querySelectorAll('#thread .msgs > .msg')].filter((m) => m.getBoundingClientRect().height > 0).map((m) => {
  const text = (q) => [...m.querySelectorAll(q)].filter((e) => e.getClientRects().length).map((e) => e.textContent.trim()).join(' | ');
  if (m.matches('.fm-run')) return 'run ' + text('.fm-name, .fm-what');
  if (m.matches('.fm-folded')) return 'line ' + text('.fm-who');
  return 'msg ' + text('.who .name');
})`);
const count = (rs, re) => rs.filter((r) => re.test(r)).length;
const picked = () => js('slk.pickedIn(slk.col)');
const toast = () => js("(() => { const t = document.getElementById('fm-toast'); return t && !t.hidden && t.getClientRects().length ? t.querySelector('.t b').textContent + (t.querySelector('.fm-undo').hidden ? '' : ' | Undo') : ''; })()");
const keyActs = (sel) => until(() => js(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); return !!b && slk.keyStill(b, performance.now()); })()`));
// mid is the middle of the first element sel finds, and box its edges.
const mid = (sel) => js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()`);
const box = (sel) => js(`(() => { const r = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect(); return r ? [r.left, r.top, r.right, r.bottom].map(Math.round) : null; })()`);
const row = (id) => `#fold-list .fl-row[data-rule="${id}"]`;
const sel = (id) => page.asReader(`(() => { const el = document.getElementById(${JSON.stringify(id)}); slk.focusColumn?.(el.closest('.stream-in')); select(el); document.activeElement?.blur?.(); slk.keyline(); })()`);
const ids = await js("[...document.querySelectorAll('#thread article.msg')].map((m) => m.id)");
// The story's rows as the list reads them.
const [R_ON, R_OFF] = ['[x] Review updates 10 folded · rule for #dock-scheduler', '[ ] Review updates Off · would fold 10 · rule for #dock-scheduler'];
const [D_ON, C_ON] = ['[x] Deploy notices 2 folded · rule for every channel', '[x] Check results 3 folded · rule for this thread'];
const [S_ON, S_OFF] = ['[x] Standup reminders 2 folded · rule for every channel', '[ ] Standup reminders Off · would fold 2 · rule for every channel'];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// order is the rules of the list's rows, top to bottom, by their names'
// first letters.
const order = () => js("[...document.querySelectorAll('#fold-list .fl-row .fl-name')].map((e) => e.title[0]).join('')");
const moves = () => sent('move-fold-rule').map((p) => [p.rule_id, p.before]);
const { drag, held } = dragging(page);
// notes is the notes the page showed since it was last asked (the first
// asking after a load starts the count). They are kept on the window:
// the harness wraps slk.toast too, at its first click, and whichever
// wraps last is slk.toast.
const notes = () => js(`(() => {
  if (window.__notes) return window.__notes.splice(0).join(' | ');
  const own = slk.toast;
  window.__notes = [];
  slk.toast = (...a) => { window.__notes.push(a[0]); return own(...a); };
  return '';
})()`);
// keysPart is the key line's name for the part the keys are in, and
// whether it shows whole.
const keysPart = () => js("(() => { const p = document.getElementById('keys-part'); return { text: p.textContent, whole: p.scrollWidth <= p.clientWidth }; })()");
// marked says how the cursor's row is marked: the page's bar at its left
// over the page's fill.
const marked = (q) => js(`(() => { const c = getComputedStyle(document.querySelector(${JSON.stringify(q)})); return { bar: c.backgroundImage.includes('gradient'), fill: c.backgroundColor }; })()`);
const fillOf = () => js("(() => { const p = document.createElement('i'); p.style.background = 'var(--keys-fill)'; document.body.append(p); const c = getComputedStyle(p).backgroundColor; p.remove(); return c; })()");
await page.timedPresses();

// ---------- The count ----------
let got = await chip();
check('the header counts what every rule folds here, with Show beside it', got?.count === '15 folded' && got.word === 'Show', got);
check('the count is a button that says its list is closed, and its title names the list: "Folded in this thread"', got?.tag === 'BUTTON' && got.open === 'false' && got.title === 'Folded in this thread', got);
check('the word\'s title says what it does, with its key', /^Show every folded message whole\s+V$/.test(got?.wordTitle || ''), got?.wordTitle);
const closedRows = await rows();
check('the thread has runs and lines of three rules, and the standup\'s messages, whose rule is off, whole',
  closedRows.includes('run Check results | 2 messages') && count(closedRows, /^line Deploy notices/) === 2 && count(closedRows, /^msg Standup bot/) === 2, closedRows);
await page.shot('foldlist-closed-1440.png');

// ---------- Open ----------
await sel(ids[1]);
await page.click('#head .fm-part');
await opens();
let l = await list();
check('a press on the count opens the list of the rules that fold here, one list in the order of his rules: each rule that is on with a check, how many it folds and how far it reaches, and the rule that is off in its place with an empty box, "Off" and what it would fold',
  l?.title === 'Folded in this thread' && same(l.rows, [R_ON, D_ON, C_ON, S_OFF]), l);
check('the list has no "Turned off" heading and no second group: it holds rows of rules alone, and each is a checkbox that says whether its rule is on',
  !l?.rows.some((r) => r.startsWith('--')) && !(await js("!!document.querySelector('#fold-list .fl-off-head')")) && l?.checked === 'menuitemcheckbox true | menuitemcheckbox true | menuitemcheckbox true | menuitemcheckbox false', l);
check('under the rules are "New rule…" with n, and "All rules…"', l?.items === 'New rule…n | All rules…', l?.items);
check('the cursor is on the first rule, the one lit row, which shows "Edit rule" and "Show here"', l?.at === `rule:${REVIEW}` && l.lit === 1 && l.buttons === 'Edit rule | Show here', l);
check('it is the page\'s top layer, and the count says its list is open', (await top()) === 'fold-list' && (await chip()).open === 'true', [await top(), await chip()]);
let line = await hints();
check('the key line says how far Enter reaches and what o does here: ↵ Turn off in #dock-scheduler, o Show here, V Show folded, e Edit rule, K J Move rule, j k Move, Esc Close',
  line.join(' / ') === '↵ Turn off in #dock-scheduler / o Show here / V Show folded / e Edit rule / KJ Move rule / jk Move / Esc Close', line);
got = await keysPart();
check('the key line names the list by its own heading, whole: "Folded in this thread"', got.text === 'Folded in this thread' && got.whole, got);
got = { ...(await marked('#fold-list .fl-row.at')), want: await fillOf() };
check('the cursor\'s row has the page\'s own mark: the bar at its left over the fill', got.bar && got.fill === got.want, got);
got = { pop: await box('#fold-list'), chip: await box('#head .fm-chip') };
const underCount = got.pop;
check('the list stands under the count, its right edge at the count\'s', Math.abs(got.pop[2] - got.chip[2]) <= 1 && got.pop[1] >= got.chip[3] && got.pop[1] - got.chip[3] <= 8, got);
got = await js(`[...document.querySelectorAll('#fold-list .fl-row')].map((r) => [r.querySelector('.fl-name').title, r.querySelector('.fl-main').title, r.querySelector('.fl-show').title].join(' | '))`);
check('each name\'s title is the whole name, each row\'s title says how far its press reaches before the press, and the button\'s says it shows here only',
  got[0] === 'Review updates | Turn off in #dock-scheduler | Show the messages of Review updates in this conversation only' && got[3].startsWith('Standup reminders | Turn on in every channel | '), got);
await page.shot('foldlist-open-1440.png');

// The cursor follows the mouse when the mouse moves, so one row is lit.
await page.mouse(...(await mid(`${row(DEPLOY)} .fl-name`)));
await until(async () => (await list()).at === `rule:${DEPLOY}`);
l = await list();
line = await hints();
check('the mouse on the second row takes the cursor there: that row alone is lit and has the buttons, and the key line says ↵ Turn off in every channel',
  l.at === `rule:${DEPLOY}` && l.lit === 1 && line.includes('↵ Turn off in every channel'), [l, line]);
await page.shot('foldlist-hover-1440.png');
await page.key('j');
check('with the mouse at rest there, j still moves the cursor', (await list()).at === `rule:${CHECKS}`, (await list()).at);
await page.key('j');
await page.key('j');
line = await hints();
check('on "New rule…" the key line reads ↵ New rule, V Show folded, j k Move, Esc Close', (await list()).at === 'new' && line.join(' / ') === '↵ New rule / V Show folded / jk Move / Esc Close', [(await list()).at, line]);
await page.shot('foldlist-on-new-1440.png');
await page.key('j');
await page.key('j');
check('j from "All rules…" goes round to the first rule', (await list()).at === `rule:${REVIEW}`, (await list()).at);
await page.key('Tab');
check('Tab moves as j does', (await list()).at === `rule:${DEPLOY}`, (await list()).at);
await page.key('Tab', { shift: true });
await page.key('ArrowDown');
got = [(await list())?.at];
await page.key('ArrowDown');
got.push((await list())?.at);
await page.key('ArrowUp');
await page.key('ArrowUp');
got.push((await list())?.at, await top());
check('the arrow keys move the cursor as j and k do, and the list stays open', JSON.stringify(got) === JSON.stringify([`rule:${DEPLOY}`, `rule:${CHECKS}`, `rule:${REVIEW}`, 'fold-list']), got);
got = await marked('#fold-list .fl-item:not(.at)');
await page.key('k');
got = { was: got, on: await marked('#fold-list .fl-item.at'), at: (await list()).at, want: await fillOf() };
check('k from the first rule goes round to "All rules…", which has the same mark', got.at === 'all' && got.on.bar && got.on.fill === got.want && !got.was.bar, got);
await page.key('j');

// ---------- Show and fold here ----------
// slk takes no request from here to release(): what o and V do here is
// done on the press, with nothing asked of slk.
const before = await picked();
hold();
await page.key('o');
await until(async () => (await chip()).count !== '15 folded');
l = await list();
got = await chip();
let now = await rows();
check('o on a rule shows its messages whole here and leaves the list open: it reads "10 shown", its box stays checked since the rule is on, and its button is "Fold here"',
  l?.rows[0] === '[x] Review updates 10 shown · rule for #dock-scheduler' && l.at === `rule:${REVIEW}` && l.buttons === 'Edit rule | Fold here', l);
check('the count says both, and its word is still Show', got.count === '5 folded · 10 shown' && got.word === 'Show', got);
check('in the thread the review\'s updates are whole and the other rules\' messages are still folded', count(now, /^msg Claude \[reviewing/) === 11 && now.includes('run Check results | 2 messages') && count(now, /^line Deploy notices/) === 2, now);
check('the key line now offers o Fold here, and Enter still turns the rule off', (await hints())[1] === 'o Fold here' && (await hints())[0] === '↵ Turn off in #dock-scheduler', await hints());
check('showing a rule\'s messages here tells slk nothing: the row and the count changed on the press, while slk took no request', !s.posts.some((p) => /fold-rule/.test(p.type)), s.posts);
release();
await page.shot('foldlist-one-shown-1440.png');
// A press on a message, left of the list.
got = await js(`(() => { const r = document.getElementById(${JSON.stringify(ids[1])}).getBoundingClientRect(); return [Math.round(r.left + 80), Math.round(r.top + r.height / 2)]; })()`);
await page.mouse(...got, true);
await until(async () => !(await list()));
got = await chip();
check('a press on a message closes the list and changes nothing else: the count still says both', (await list()) === null && got.count === '5 folded · 10 shown' && got.word === 'Show' && got.open === 'false', got);
await page.shot('foldlist-press-outside-1440.png');
await page.click('#head .fm-all');
await until(async () => (await chip()).word === 'Fold');
got = await chip();
now = await rows();
check('one press on Show then shows the rest: every message whole, "15 folded messages shown", and the word is Fold', got.count === '15 folded messages shown' && got.word === 'Fold' && !now.some((r) => /^(run|line)/.test(r)), [got, now]);
await page.shot('foldlist-all-shown-1440.png');
await page.click('#head .fm-all');
await until(async () => (await chip()).word === 'Show');
check('and Fold folds them all again', (await chip()).count === '15 folded' && JSON.stringify(await rows()) === JSON.stringify(closedRows), [await chip(), await rows()]);
// V in the list is every rule at once.
await page.click('#head .fm-part');
await opens();
await page.key('V');
await until(async () => (await chip()).word === 'Fold');
l = await list();
check('V in the list shows every rule\'s messages: each row of a rule that is on reads "shown" with its box still checked, the list stays open, and the key line offers V Fold shown',
  l?.rows.slice(0, 3).every((r) => r.startsWith('[x]') && r.includes(' shown ')) && (await hints()).includes('V Fold shown'), [l, await hints()]);
await page.key('V');
await until(async () => (await chip()).word === 'Show');
check('V again folds them', same((await list())?.rows, [R_ON, D_ON, C_ON, S_OFF]), await list());
// A press on the row's button does what o does.
await page.click(`${row(REVIEW)} .fl-show`);
await until(async () => (await chip()).count !== '15 folded');
got = [(await list())?.rows[0], (await chip()).count, s.posts.filter((p) => /fold-rule/.test(p.type)).length];
check('a press on "Show here" does what o does, and tells slk nothing', got[0] === '[x] Review updates 10 shown · rule for #dock-scheduler' && got[1] === '5 folded · 10 shown' && got[2] === 0, got);
await page.untilClickActs(await mid(`${row(REVIEW)} .fl-show`));
await page.click(`${row(REVIEW)} .fl-show`);
await until(async () => (await chip()).count === '15 folded');

// ---------- Off and on ----------
const showAt = await box(`${row(REVIEW)} .fl-show`);
await keyActs(`${row(REVIEW)} .fl-main`);
hold();
await page.key('Enter');
await page.key('Enter');
await sleep(200);
l = await list();
check('Enter asks slk, and the row changes when slk answers: until then it stands as it was, and a second Enter on the same rule asks nothing more',
  sent('set-fold-rule-on').length === 1 && l.rows[0] === R_ON && l.said === '', [sent('set-fold-rule-on'), l]);
release();
await until(async () => (await list())?.said);
await sleep(150);
l = await list();
check('Enter turns the cursor\'s rule off: slk is told which rule, in the workspace the list was drawn for, in one request',
  JSON.stringify(sent('set-fold-rule-on').map((p) => [p.team, p.rule_id, p.on])) === JSON.stringify([[HARBOR, REVIEW, false]]), sent('set-fold-rule-on'));
check('the row has not moved: it is still first, its box empty, and reads "Off · would fold 10", as the rule that was off before does',
  same(l.rows, [R_OFF, D_ON, C_ON, S_OFF]) && l.at === `rule:${REVIEW}`, l);
check('the list\'s head says how far that went, with Undo: "Review updates is off in #dock-scheduler"', l.said === 'Review updates is off in #dock-scheduler | Undou', l.said);
check('a rule that is off has nothing to show here: its row offers "Edit rule" alone, and the room of "Show here" stays where it was', l.buttons === 'Edit rule' && same(await box(`${row(REVIEW)} .fl-show`), showAt), [l.buttons, showAt, await box(`${row(REVIEW)} .fl-show`)]);
got = s.posts.length;
await page.key('o');
await sleep(150);
check('o on a rule that is off does nothing: nothing is sent, and the list stands as it was', s.posts.length === got && same((await list()).rows, [R_OFF, D_ON, C_ON, S_OFF]) && (await top()) === 'fold-list', [s.posts.slice(got), await list()]);
check('the count is 5 folded', (await chip()).count === '5 folded', await chip());
line = await hints();
check('the key line: ↵ Turn on in #dock-scheduler first, then u Undo, and no o, which has nothing to show', line[0] === '↵ Turn on in #dock-scheduler' && line[1] === 'u Undo' && !line.some((h) => h.startsWith('o ')), line);
check('no toast stands beside the list for it', (await toast()) === '', await toast());
await page.shot('foldlist-turned-off-1440.png');
// A press on the row's box turns the same rule on again.
const boxAt = await mid(`${row(REVIEW)} .fl-box`);
await page.untilClickActs(boxAt);
await page.mouse(...boxAt, true);
await until(async () => (await list())?.said.startsWith('Review updates is on'));
l = await list();
check('a press on the box turns the same rule on again, in one request: the row has its check and "10 folded", and the head says "Review updates is on in #dock-scheduler"',
  sent('set-fold-rule-on').length === 2 && sent('set-fold-rule-on').at(-1)?.on === true && sent('set-fold-rule-on').at(-1).rule_id === REVIEW && l.rows[0] === R_ON && l.said === 'Review updates is on in #dock-scheduler | Undou', [sent('set-fold-rule-on'), l]);
// And a press on the row's words turns it off.
const nameAt = await mid(`${row(REVIEW)} .fl-name`);
await page.untilClickActs(nameAt);
await page.mouse(...nameAt, true);
await until(async () => (await list())?.said.startsWith('Review updates is off'));
check('a press on the row\'s words turns the rule off', sent('set-fold-rule-on').length === 3 && sent('set-fold-rule-on').at(-1)?.on === false && (await list()).rows[0] === R_OFF, [sent('set-fold-rule-on'), await list()]);
await keyActs('#fold-list .fm-said-undo');
await notes();
const undoWas = await js("[document.querySelector('#fold-list .fm-said-undo').dataset.change, slk.identity(document.querySelector('#fold-list .fm-said-undo'))]");
const nextUndo = page.whenTrue("document.querySelector('#fold-list .fm-said-words')?.textContent.startsWith('Review updates is on')");
await page.key('u');
const nextUndoAt = await nextUndo;
await until(async () => (await list())?.rows[0].startsWith('[x]'));
l = await list();
check('u takes the last change back and the head names the change before it, which the next u takes back: the rule is on, and the head says "is on" with Undo',
  JSON.stringify(sent('undo-fold-rule').map((p) => p.change)) === '[3]' && l.rows[0] === R_ON && l.said === 'Review updates is on in #dock-scheduler | Undou', [sent('undo-fold-rule'), l]);
got = await js("[document.querySelector('#fold-list .fm-said-undo').dataset.change, slk.identity(document.querySelector('#fold-list .fm-said-undo'))]");
check('the Undo that shows now carries the number of the change it takes back, so it is another control than the Undo before it', got[0] === '2' && undoWas[0] === '3' && got[1] !== undoWas[1], [undoWas, got]);
await page.key('u', { unseen: true, at: nextUndoAt + 100 });
await sleep(150);
got = await notes();
check('a second u 100 ms after the head changed takes nothing back: one change was undone, and a note says to read the line first',
  JSON.stringify(sent('undo-fold-rule').map((p) => p.change)) === '[3]' && got === 'That line just changed. Read it, then press u again.', [sent('undo-fold-rule'), got]);
await keyActs('#fold-list .fm-said-undo');
await page.key('u');
await until(async () => (await list())?.rows[0] === R_OFF);
check('a second u takes that one back too: the rule is off again, as it was after the first change', JSON.stringify(sent('undo-fold-rule').map((p) => p.change)) === '[3,2]' && (await list()).said === 'Review updates is off in #dock-scheduler | Undou', [sent('undo-fold-rule'), await list()]);
await page.key('Escape');
await until(toast);
check('Esc closes the list and hands the Undo it showed to the page\'s toast', (await list()) === null && (await toast()) === 'Review updates is off in #dock-scheduler | Undo' && (await top()) === '', [await toast(), await top()]);
check('the cursor in the thread is where it was', (await picked()) === before, [before, await picked()]);

// ---------- Opened again, from More ----------
// menu is the More menu's rows as they read.
const menu = () => js(`(() => {
  const p = document.getElementById('more-menu');
  if (!p || p.hidden || !p.querySelector('.more-row')) return null;
  return { rows: [...p.querySelectorAll('.more-row')].map((e) => e.querySelector('.lab').textContent), at: p.querySelector('.more-row.at .lab')?.textContent || '' };
})()`);
await sel(ids[1]);
await page.key('M');
await until(menu);
let m = await menu();
check('More on a message no rule folds has "Folded in this thread…" right after "Fold messages like this…", and its cursor starts on its first row as before',
  m?.rows[m.rows.indexOf('Fold messages like this…') + 1] === 'Folded in this thread…' && m.at === m.rows[0] && m.rows[0] === 'Copy text', m);
await page.shot('foldlist-more-1440.png');
await page.click('#more-menu .more-row[data-k^="Folded in this thread"]');
await opens();
l = await list();
check('that row opens the list, and the rule turned off stands where it stood: first, its box empty, the order as it was, with the cursor on it',
  same(l?.rows, [R_OFF, D_ON, C_ON, S_OFF]) && l.at === `rule:${REVIEW}`, l);
await page.shot('foldlist-reopened-1440.png');
line = await hints();
check('on a rule that is off the key line reads ↵ Turn on in #dock-scheduler, with no o beside it', (await list()).at === `rule:${REVIEW}` && line[0] === '↵ Turn on in #dock-scheduler' && !line.some((h) => h.startsWith('o ')), line);
await page.key('Enter');
await until(async () => (await list())?.rows[0].startsWith('[x]'));
l = await list();
check('Enter there turns the rule on where it stands, with its check and what it folds',
  sent('set-fold-rule-on').at(-1)?.on === true && same(l.rows, [R_ON, D_ON, C_ON, S_OFF]) && (await chip()).count === '15 folded', [l, await chip()]);
await page.key('j');
await page.key('j');
await page.key('j');
await page.key('Enter');
await until(async () => (await list())?.rows[3].startsWith('[x]'));
check('Enter on the other rule that is off turns it on too', sent('set-fold-rule-on').at(-1)?.rule_id === STANDUP && sent('set-fold-rule-on').at(-1).on === true && same((await list()).rows, [R_ON, D_ON, C_ON, S_ON]) && (await chip()).count === '17 folded', [await list(), await chip()]);
await keyActs('#fold-list .fm-said-undo');
await page.key('u');
await until(async () => (await chip()).count === '15 folded');

// ---------- A message arrives ----------
await page.key('k');
const stood = await js(`[...document.querySelectorAll('#fold-list .fl-row')].map((r) => Math.round(r.getBoundingClientRect().top))`);
model.arrived = true;
s.push('thread', { by: '' });
await until(async () => (await chip()).count === '16 folded');
l = await list();
check('a review update that arrives while the list is open moves the numbers where they are: the count reads 16 folded and the row 11 folded; no row moved and the cursor stayed',
  l?.rows[0] === '[x] Review updates 11 folded · rule for #dock-scheduler' && l.at === `rule:${CHECKS}`
  && JSON.stringify(await js(`[...document.querySelectorAll('#fold-list .fl-row')].map((r) => Math.round(r.getBoundingClientRect().top))`)) === JSON.stringify(stood), [l, await chip(), stood]);
await page.shot('foldlist-arrived-1440.png');
model.arrived = false;
s.push('thread', { by: '' });
await until(async () => (await chip()).count === '15 folded');

// ---------- Edit rule, New rule, All rules ----------
const dialog = () => js(`(() => {
  const p = document.querySelector('.fd-shade');
  if (!p || p.hidden) return null;
  return { title: p.querySelector('#fd-title').textContent, name: p.querySelector('[name="name"]').value, leave: p.querySelector('.fd-leave').textContent, count: p.querySelector('.fd-count')?.textContent || '' };
})()`);
await page.key('e');
await until(async () => (await dialog())?.count);
let d = await dialog();
check('e opens the rule\'s dialog on the cursor\'s rule, in the list\'s place, and its way out reads "Back to the list" on its button and in the key line',
  d?.title === 'Edit rule' && d.name === 'Check results' && d.leave === 'Back to the list' && (await list()) === null && (await hints()).includes('Esc Back to the list'), [d, await hints()]);
await page.click('.fd-panel [name="name"]');
await page.type('!');
d = await dialog();
check('once a field differs from the rule as kept it reads "Discard changes"', d.leave === 'Discard changes' && (await hints()).includes('Esc Discard changes'), [d, await hints()]);
await page.key('Backspace');
check('and "Back to the list" again when the field is put back', (await dialog()).leave === 'Back to the list', await dialog());
await page.key('Escape');
await opens();
check('Esc there comes back to the list, the cursor on that rule, and saves nothing', (await list())?.at === `rule:${CHECKS}` && !sent('save-fold-rule').length && (await dialog()) === null, await list());
await page.key('n');
await until(dialog);
d = await dialog();
check('n opens the dialog for a new rule, empty, with the same way back', d?.title === 'New rule' && d.name === '' && d.leave === 'Back to the list', d);
await page.key('Escape');
await opens();
await page.click('#fold-list .fl-item[data-stop="all"]');
await until(async () => (await top()) === 'fold-all');
check('"All rules…" closes the list and opens all rules', (await top()) === 'fold-all' && (await list()) === null, await top());
await page.key('Escape');
await until(async () => (await top()) === '');
// Enter pressed twice on "All rules…": the second is no press on the
// rule all rules opens on.
await page.click('#head .fm-part');
await opens();
await page.key('k');
got = { at: (await list()).at, turns: sent('set-fold-rule-on').length };
await notes();
const enterAt = (await js('performance.now()')) + 30;
await page.key('Enter', { unseen: true, at: enterAt });
await page.key('Enter', { unseen: true, at: enterAt + 120 });
await until(async () => (await top()) === 'fold-all');
await sleep(200);
got = { ...got, top: await top(), turned: sent('set-fold-rule-on').length, notes: await notes() };
check('Enter on "All rules…" and Enter again 120 ms later open all rules and change no rule: a note says to look, then press Enter again',
  got.at === 'all' && got.top === 'fold-all' && got.turned === got.turns && got.notes === '“All rules” just ran. Look, then press Enter again.', got);
await page.key('Escape');
await until(async () => (await top()) === '');

// Any other key closes the list and does nothing else.
await page.click('#head .fm-part');
await opens();
const posts = s.posts.length;
await page.key('r');
check('a key the list has no use for closes it and does nothing else', (await list()) === null && (await top()) === '' && s.posts.length === posts, [await top(), s.posts.slice(posts)]);
await page.click('#head .fm-part');
await opens();
await page.click('#head .fm-part');
check('a press on the count while its list is open closes it', (await list()) === null && (await chip()).open === 'false', await chip());
check('the list of actions offers both lists, each named by its verb: "List rules that fold here…" and "Open all Folded messages rules"',
  await js("['List rules that fold here…', 'Open all Folded messages rules'].every((want) => slk.runnable().some((p) => p.rows.some((r) => r.label === want)))"));
await page.asReader("slk.runnable().flatMap((p) => p.rows).find((r) => r.label === 'List rules that fold here…').run()");
await opens();
check('"List rules that fold here…" opens the list', (await list())?.title === 'Folded in this thread', await list());
await page.key('Escape');

// ---------- Moving a rule ----------
await load('story');
await page.click('#head .fm-part');
await opens();
await page.key('j');
let sets = sent('set-fold-rule-on').length;
await page.key('J');
await until(async () => (await order()) === 'RCDS');
l = await list();
check('J moves the cursor\'s rule one row down: slk is told the rule and the rule it then stands before, in one request; the list shows the new order with the cursor still on the moved rule, and the head says "Deploy notices moved" with Undo',
  same(moves(), [[DEPLOY, STANDUP]]) && (await order()) === 'RCDS' && l.at === `rule:${DEPLOY}` && l.said === 'Deploy notices moved | Undou', [moves(), await order(), l]);
await page.key('K');
await until(async () => (await order()) === 'RDCS');
check('K moves it one row up again: slk is told the rule it then stands before', same(moves().at(-1), [DEPLOY, CHECKS]) && (await order()) === 'RDCS' && (await list()).at === `rule:${DEPLOY}`, [moves(), await order()]);
await page.key('ArrowDown', { shift: true });
await until(async () => (await order()) === 'RCDS');
await page.key('ArrowUp', { shift: true });
await until(async () => (await order()) === 'RDCS');
check('Shift with the down and the up arrow moves the rule as J and K do, and the list stays open', moves().length === 4 && (await order()) === 'RDCS' && (await top()) === 'fold-list', [moves(), await order(), await top()]);
await page.key('k');
await page.key('K');
await page.key('j');
await page.key('j');
await page.key('j');
await page.key('J');
await sleep(200);
check('K on the first rule and J on the last move nothing and send nothing: the list stays open with its order', moves().length === 4 && (await order()) === 'RDCS' && (await list())?.at === `rule:${STANDUP}`, [moves(), await order(), await list()]);
// A rule that is off, moved between two that are on.
await page.key('K');
await until(async () => (await order()) === 'RDSC');
await page.key('K');
await until(async () => (await order()) === 'RSDC');
l = await list();
check('a rule that is off, moved up twice, stands in the place he gave it between two rules that are on, its box empty', same(l.rows, [R_ON, S_OFF, D_ON, C_ON]) && l.at === `rule:${STANDUP}`, l);
await page.shot('foldlist-off-in-middle-1440.png');
await keyActs(`${row(STANDUP)} .fl-main`);
await page.key('Enter');
await until(async () => (await list())?.rows[1].startsWith('[x]'));
check('Enter turns it on where it stands: no row moves', same((await list()).rows, [R_ON, S_ON, D_ON, C_ON]) && sent('set-fold-rule-on').length === sets + 1, await list());
await page.shot('foldlist-after-enter-1440.png');
await keyActs('#fold-list .fm-said-undo');
await page.key('u');
await until(async () => (await list())?.rows[1].startsWith('[ ]'));
l = await list();
check('u takes the turn back, and the head then offers the move before it with Undo', same(l.rows, [R_ON, S_OFF, D_ON, C_ON]) && l.said === 'Standup reminders moved | Undou', l);
await keyActs('#fold-list .fm-said-undo');
await page.key('u');
await until(async () => (await order()) === 'RDSC');
check('u takes the last move back: the rule stands where it stood before it', (await order()) === 'RDSC' && (await list()).said === 'Standup reminders moved | Undou', [await order(), await list()]);
// A slow slk: a second J on the same rule while the first is unanswered.
got = moves().length;
hold();
await page.key('J');
await page.key('J');
await sleep(200);
check('J asks slk, and the row moves when slk answers: until then the order stands, and a second J on the same rule asks nothing more', moves().length === got + 1 && (await order()) === 'RDSC', [moves().slice(got), await order()]);
release();
await until(async () => (await order()) === 'RDCS');
// The order after the list opens again, and after the page loads again.
await page.key('K');
await until(async () => (await order()) === 'RDSC');
await page.key('Escape');
await until(async () => !(await list()));
await page.click('#head .fm-part');
await opens();
got = [await order()];
await page.open(s.url);
await until(() => js("!!document.querySelector('#thread article.msg')"));
await sleep(200);
await page.click('#head .fm-part');
await opens();
got.push(await order(), (await list()).rows[2]);
check('the order he gave is the order the list has when it opens again, and when the page loads again', same(got, ['RDSC', 'RDSC', S_OFF]), got);
// A move slk refuses: the rule is gone from slk's rules since the list was drawn.
const keptRules = model.rules.slice();
model.rules = model.rules.filter((r) => r.id !== REVIEW);
got = moves().length;
await page.key('J');
await until(async () => (await list())?.said);
l = await list();
check('a move of a rule slk no longer keeps is refused: the head says the rule by its name, "Review updates is already gone.", and no row moved',
  moves().length === got + 1 && l.said.startsWith('Review updates is already gone.') && (await order()) === 'RDSC', [moves().slice(got), l, await order()]);
model.rules = keptRules;

// A drag of a row.
await load('story');
await page.click('#head .fm-part');
await opens();
sets = sent('set-fold-rule-on').length;
got = moves().length;
const rowBox = async (id) => box(row(id));
let [cb, sb] = [await rowBox(CHECKS), await rowBox(STANDUP)];
let grip = await mid(`${row(REVIEW)} .fl-name`);
let midDrag = await drag(grip, [grip[0] + 30, Math.round((cb[3] + sb[1]) / 2)], { during: held });
check('a row held by its words and moved is lifted: it stays in its place, a chip with the rule\'s name is up, a line shows between the two rows the drop would go between, the pointer is a closed hand, no row offers its buttons, and the key line names Esc Cancel alone',
  midDrag.lifted === REVIEW && midDrag.chip === 'Review updates' && !!midDrag.line && midDrag.line[1] >= cb[3] - 3 && midDrag.line[3] <= sb[1] + 3 && midDrag.cursor === 'grabbing' && midDrag.buttons === 0 && midDrag.keys === 'Esc Cancel', { midDrag, cb, sb });
await until(async () => (await order()) === 'DCRS');
l = await list();
check('the release drops it there: one move is sent, naming the rule and the rule it then stands before; the list shows the new order, the head says "Review updates moved" with Undo, and the release turned no rule off',
  same(moves().slice(got), [[REVIEW, STANDUP]]) && (await order()) === 'DCRS' && l.said === 'Review updates moved | Undou' && sent('set-fold-rule-on').length === sets && same(l.rows, [D_ON, C_ON, R_ON, S_OFF]), [moves().slice(got), l]);
got = await held();
check('after the drop nothing of the drag is left: no row lifted, no line, no chip', !got.lifted && !got.line && !got.chip && got.cursor !== 'grabbing', got);
// Up, to the top.
got = moves().length;
grip = await mid(`${row(STANDUP)} .fl-name`);
let db = await rowBox(DEPLOY);
await drag(grip, [grip[0] + 30, db[1] + 4]);
await until(async () => (await order()) === 'SDCR');
check('a row dragged over the first row goes to the top: slk is told the rule it then stands before, the first', same(moves().slice(got), [[STANDUP, DEPLOY]]) && (await order()) === 'SDCR', [moves().slice(got), await order()]);
// A slot beside the row held changes nothing.
got = moves().length;
grip = await mid(`${row(DEPLOY)} .fl-name`);
cb = await rowBox(CHECKS);
midDrag = await drag(grip, [grip[0] + 30, cb[1] + 6], { during: held });
check('a row held over the slot it stands beside shows no line, and its release there sends nothing and turns no rule: the pointer says there is nowhere to go',
  midDrag.lifted === DEPLOY && !midDrag.line && midDrag.cursor === 'no-drop' && moves().length === got && sent('set-fold-rule-on').length === sets && (await order()) === 'SDCR', [midDrag, moves().slice(got)]);
// Esc ends a drag.
grip = await mid(`${row(DEPLOY)} .fl-name`);
sb = await rowBox(REVIEW);
midDrag = await drag(grip, [grip[0] + 30, sb[3] - 4], { during: held, release: false });
await page.key('Escape', { unseen: true });
await sleep(120);
const afterEsc = await held();
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: grip[0] + 30, y: sb[3] - 4, button: 'left', buttons: 0, clickCount: 1 });
await page.ended();
await sleep(150);
check('Esc while a row is held ends the drag and leaves the list open: nothing is sent at Esc or at the release after it, and no rule is turned',
  !!midDrag.line && !afterEsc.lifted && !afterEsc.line && !afterEsc.chip && (await top()) === 'fold-list' && moves().length === got && sent('set-fold-rule-on').length === sets && (await order()) === 'SDCR', [midDrag, afterEsc, await top(), moves().slice(got)]);
// A press on a row's button is that button's: it holds no row.
grip = await mid(`${row(DEPLOY)} .fl-edit`);
midDrag = await drag(grip, [grip[0], grip[1] + 40], { during: held, release: false });
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: grip[0], y: grip[1] + 40, button: 'left', buttons: 0, clickCount: 1 });
await page.ended();
await sleep(150);
check('a press on "Edit rule" that moves holds no row', !midDrag.lifted && !midDrag.chip && moves().length === got, midDrag);
if (await dialog()) {
  await page.key('Escape');
  await opens();
}
await page.key('Escape');

// ---------- One rule, and its last rule turned off ----------
await load('one');
got = await chip();
check('a thread one rule folds: the count is 10 folded', got?.count === '10 folded' && got.word === 'Show', got);
await page.click('#head .fm-part');
await opens();
check('its list has the one rule', same((await list()).rows, [R_ON]) && !(await hints()).some((h) => h.endsWith('Move rule')), [await list(), await hints()]);
await page.shot('foldlist-one-rule-1440.png');
await page.key('Enter');
await until(async () => (await list())?.said);
got = await chip();
l = await list();
check('with its last rule turned off the count stays, as "0 folded" with no word beside it, and the list is still open with the rule in place, off',
  got?.count === '0 folded' && got.word === '' && same(l.rows, [R_OFF]), [got, l]);
await page.shot('foldlist-last-off-1440.png');
await page.key('Escape');
await until(async () => !(await list()));
got = await chip();
check('the list closed, the count still reads "0 folded", and the thread\'s key line has no V: there is nothing to show', got?.count === '0 folded' && !(await hints()).some((h) => h.startsWith('V ')), [got, await hints()]);
await page.shot('foldlist-only-off-1440.png');
await page.click('#head .fm-part');
await opens();
l = await list();
check('it opens the list, where the rule stands with its box empty and Enter turns it on again', same(l.rows, [R_OFF]) && (await hints())[0] === '↵ Turn on in #dock-scheduler', [l, await hints()]);
await page.key('Enter');
await until(async () => (await chip()).count === '10 folded');
check('Enter does, and the count is 10 folded with Show again', (await chip()).word === 'Show', await chip());
await page.key('Escape');

// ---------- No rule ----------
await load('none');
check('a thread no rule matches has no count', (await chip()) === null, await chip());
await sel(ids[1]);
await page.key('M');
await until(menu);
m = await menu();
check('More on a message there still has "Folded in this thread…"', m?.rows.includes('Folded in this thread…'), m);
await page.shot('foldlist-more-no-count-1440.png');
await page.click('#more-menu .more-row[data-k^="Folded in this thread"]');
await opens();
l = await list();
got = { pop: await box('#fold-list'), head: await box('#head'), underCount };
check('it opens the list, which says no rule folds here and how to make one, over "New rule…" and "All rules…"',
  l?.none === 'No rule folds messages here. To make one, open More on a message.' && !l.rows.length && l.items === 'New rule…n | All rules…' && l.at === 'new', l);
check('with no count in the header the list hangs where the list under a count hangs: the same top and the same right edge',
  Math.abs(got.pop[1] - underCount[1]) <= 1 && Math.abs(got.pop[2] - underCount[2]) <= 1, got);
await page.shot('foldlist-none-1440.png');
await page.key('Escape');

// ---------- Nine rules ----------
await load('nine');
check('a thread nine rules reach: eight fold 24 messages', (await chip())?.count === '24 folded', await chip());
await page.click('#head .fm-part');
await opens();
got = await js(`(() => {
  const l = document.querySelector('#fold-list .fl-list'), lr = l.getBoundingClientRect();
  const whole = [...l.querySelectorAll('.fl-row')].filter((r) => { const b = r.getBoundingClientRect(); return b.top >= lr.top - 0.5 && b.bottom <= lr.bottom + 0.5; }).length;
  const items = [...document.querySelectorAll('#fold-list .fl-item')].map((e) => e.getBoundingClientRect());
  const pop = document.getElementById('fold-list').getBoundingClientRect();
  return { rows: l.querySelectorAll('.fl-row').length, whole, scrolls: l.scrollHeight > l.clientHeight, more: l.matches('.fl-more'), itemsIn: items.every((b) => b.bottom <= pop.bottom && b.top >= lr.bottom), inWindow: pop.bottom <= innerHeight };
})()`);
check('nine rows are more than fit: seven show whole and the next is cut by the soft edge, the rows scroll under the heading, and "New rule…" and "All rules…" stay below them, inside the window',
  got.rows === 9 && got.whole === 7 && got.scrolls && got.more && got.itemsIn && got.inWindow, got);
await page.shot('foldlist-nine-1440.png');
for (let i = 0; i < 8; i++) await page.key('j');
got = await js(`(() => {
  const l = document.querySelector('#fold-list .fl-list').getBoundingClientRect(), r = document.querySelector('#fold-list .fl-row.at').getBoundingClientRect();
  return { at: document.querySelector('#fold-list .at').textContent.slice(0, 11), whole: r.top >= l.top - 0.5 && r.bottom <= l.bottom + 0.5 };
})()`);
check('j to the ninth row scrolls it into view whole', got.at === 'Standup bot' && got.whole, got);
await page.key('Escape');

// ---------- Long names ----------
// words is each row's words as they are drawn: the name and the reach as
// written and whole, whether each is drawn inside its room, the count,
// and the share of the words' room the name takes.
const words = () => js(`[...document.querySelectorAll('#fold-list .fl-row')].map((r) => {
  const [, name, n, reach] = r.querySelector('.fl-main').children;
  const w = (e) => Math.round(e.getBoundingClientRect().width * 10) / 10;
  const out = reach.hidden;
  const room = w(name) + w(n) + (out ? 0 : w(reach));
  return { name: name.textContent, whole: name.title, nameFits: name.scrollWidth <= name.clientWidth, n: n.textContent, nWhole: n.scrollWidth <= n.clientWidth,
    reach: out ? 'out' : reach.textContent, reachWhole: reach.dataset.whole, reachFits: out || reach.scrollWidth <= reach.clientWidth, share: Math.round((w(name) / room) * 100), doRoom: w(r.querySelector('.fl-do')) };
})`);
// cutRight: text is whole, or a start of whole with the ellipsis right
// after a letter of it.
const cutRight = (text, whole) => text === whole || (text.endsWith('…') && whole.startsWith(text.slice(0, -1)) && !/\s…$/.test(text));
const LEAST = '· rule for #'.length + 12;
const widths = [];
for (const w of [1440, 760]) {
  await page.size(w, 820);
  await load('long');
  await page.click('#head .fm-part');
  await opens();
  const first = await words();
  widths.push(Math.round((await box('#fold-list'))[2] - (await box('#fold-list'))[0]));
  check(`at ${w} wide, long names: every count is whole, a long name is cut first, the short name is whole, and beside a reach that names a channel a name takes at most 55% of the words' room`,
    first.every((x) => x.nWhole) && first[0].name !== first[0].whole && first[1].name !== first[1].whole && first[2].name === 'Breaker trips' && first[2].share <= 55 && first[2].reach !== 'out', first);
  check(`at ${w} wide every cut is written, not drawn: no name and no reach runs past its room, and a cut name is a start of the name with the ellipsis right after its last letter, never after a space`,
    first.every((x) => x.nameFits && x.reachFits && cutRight(x.name, x.whole)), first);
  check(`at ${w} wide a reach that names the long channel is cut inside the channel's name and keeps "rule for #" and at least twelve letters of it (beside the short name), or is left out with its dot where less fits, and the name then has the room (beside the long name); the reach "every channel" is whole`,
    [0, 2, 3].every((i) => first[i].reach === 'out' || (cutRight(first[i].reach, first[i].reachWhole) && first[i].reach.length - 1 >= LEAST)) && first[2].reach !== 'out' && first[2].reach !== first[2].reachWhole
    && first[0].reach === 'out' && first[0].share > 55 && first[1].reach === '· rule for every channel', first);
  check(`at ${w} wide every row keeps the room of its two buttons`, first.every((x) => x.doRoom > 100), first.map((x) => x.doRoom));
  await page.shot(`foldlist-long-names-${w}.png`);
  await page.key('j');
  await page.key('j');
  const second = await words();
  check(`at ${w} wide the cursor on the short row changes no word of any row`, (await list()).at.startsWith('rule:') && JSON.stringify(second) === JSON.stringify(first), [first, second]);
  line = await hints();
  check(`at ${w} wide the key line says the reach whole: ↵ Turn off in #north-terminal-reefer-operations`, line.includes('↵ Turn off in #north-terminal-reefer-operations'), line);
  got = await js(`[...document.querySelectorAll('#fold-list .fl-name')].map((e) => e.title)`);
  check(`at ${w} wide a cut name's title is the whole name`, got[0] === 'Reefer temperature alarms that cleared on their own' && got[3] === 'Shift handover summaries for the night crew', got);
  // The head's line with a long name: the name gives way, the rest and
  // Undo stay whole, and the head stays one line.
  const headWas = await box('#fold-list .fl-head');
  await page.key('k');
  await page.key('k');
  await page.key('Enter');
  await until(async () => (await list())?.said);
  got = await js(`(() => {
    const said = document.querySelector('#fold-list .fm-said'), name = said.querySelector('.fm-said-name'), rest = said.querySelector('.fm-said-rest'), undo = said.querySelector('.fm-said-undo');
    const pop = document.getElementById('fold-list').getBoundingClientRect(), u = undo.getBoundingClientRect();
    return { name: name?.textContent, nameFits: !!name && name.scrollWidth <= name.clientWidth, rest: rest?.textContent, restWhole: !!rest && rest.scrollWidth <= rest.clientWidth, undoWhole: undo.scrollWidth <= undo.clientWidth && u.right <= pop.right - 5 && u.left > pop.left,
      title: said.querySelector('.fm-said-words').title, high: Math.round(said.getBoundingClientRect().height) };
  })()`);
  check(`at ${w} wide the head says a change to a rule with a long name in one line: the name is cut with the one ellipsis, right after a letter, what was done and where are whole, Undo is whole, and the head is as high as it was`,
    got.name !== 'Reefer temperature alarms that cleared on their own' && cutRight(got.name || '', 'Reefer temperature alarms that cleared on their own') && got.nameFits && got.rest === ' is off in #north-terminal-reefer-operations' && got.restWhole && got.undoWhole
    && JSON.stringify(await box('#fold-list .fl-head')) === JSON.stringify(headWas) && got.title === 'Reefer temperature alarms that cleared on their own is off in #north-terminal-reefer-operations', [got, headWas, await box('#fold-list .fl-head')]);
  got = [await js("document.querySelector('#fold-list .fl-row .fl-n').textContent"), (await chip()).count];
  check(`at ${w} wide the rule turned off stays in its row as "Off · would fold 3", and the count reads "6 folded"`, got[0] === 'Off · would fold 3' && got[1] === '6 folded', got);
  await page.shot(`foldlist-long-said-${w}.png`);
  await page.key('Escape');
}
check('the list is one width at 1440 and at 760, so its rows read the same', widths[0] === widths[1] && widths[0] === 604, widths);
// The cut itself, over every room from 30 to 330 px.
got = await js(`(() => {
  const el = document.createElement('span');
  el.style.cssText = 'display:inline-block;overflow:hidden;white-space:nowrap;font:500 13.5px/20px sans-serif';
  document.body.append(el);
  const whole = 'Shift handover summaries for the night crew', bad = [];
  let cuts = 0;
  for (let w = 30; w <= 330; w += 3) {
    el.style.width = w + 'px';
    slk.foldrules.cut(el, whole, String(w));
    const t = el.textContent;
    if (t !== whole) cuts++;
    if (el.scrollWidth > el.clientWidth || !(t === whole || (t.endsWith('…') && whole.startsWith(t.slice(0, -1)) && !/\\s…$/.test(t)))) bad.push([w, t]);
  }
  el.remove();
  return { cuts, bad };
})()`);
check('a name cut to any room from 30 to 330 px fits it and ends in the ellipsis right after a letter: no cut ends "for …"', got?.cuts > 50 && !got.bad.length, got);
// A list too narrow for a reach's least beside any name: the reach
// goes, with its dot.
await load('long');
await page.click('#head .fm-part');
await opens();
await js("(() => { document.getElementById('fold-list').style.width = '480px'; dispatchEvent(new Event('resize')); return true; })()");
await sleep(200);
got = await words();
check('in a list 480 px wide, where not even "rule for #" and twelve letters of the channel fit beside the short name, every reach that would be cut shorter than that is left out with its dot, "every channel" beside a long name too; the short name is whole, and nothing runs past its room',
  got.length === 4 && got.every((x) => x.reach === 'out' && x.nWhole && x.nameFits && x.reachFits && cutRight(x.name, x.whole)) && got[2].name === 'Breaker trips', got);
await page.shot('foldlist-long-names-narrow-760.png');
await js("(() => { document.getElementById('fold-list').style.width = ''; dispatchEvent(new Event('resize')); return true; })()");
await page.key('Escape');

// ---------- At 760 wide ----------
await load('story');
await page.click('#head .fm-part');
await opens();
// A point of a message that the list does not cover.
got = await js(`(() => {
  for (const m of document.querySelectorAll('#thread article.msg')) {
    const r = m.getBoundingClientRect();
    const at = [Math.round(r.left + 80), Math.round(r.top + r.height / 2)];
    if (r.height > 0 && r.bottom < innerHeight - 40 && document.elementFromPoint(...at)?.closest('article.msg') === m && !document.elementFromPoint(...at).closest('a, button')) return at;
  }
  return null;
})()`);
await page.mouse(...got, true);
await until(async () => !(await list()));
got = await chip();
check('at 760 wide a press on a message beside the list closes it and changes nothing else', (await list()) === null && got.count === '15 folded' && got.word === 'Show' && got.open === 'false', got);
await page.click('#head .fm-all');
await until(async () => (await chip()).word === 'Fold');
got = await chip();
now = await rows();
check('at 760 wide a press on Show then shows every message whole: the count says "15 shown", its short form where the title beside it is cut, and the word is Fold', got.count === '15 shown' && got.word === 'Fold' && !now.some((r) => /^(run|line)/.test(r)), [got, now]);
await page.shot('foldlist-all-shown-760.png');
await page.click('#head .fm-all');
await until(async () => (await chip()).word === 'Show');
await page.size(1440, 820);

// ---------- A name that holds markup ----------
show('story');
rename(REVIEW, '<b>Bold</b><img src=x onerror="window.__ran=1">');
await page.open(s.url);
await until(() => js("!!document.querySelector('#thread article.msg')"));
await sleep(200);
await page.click('#head .fm-part');
await opens();
await page.key('Enter');
await until(async () => (await list())?.said);
got = await js(`(() => {
  const p = document.getElementById('fold-list');
  return { name: p.querySelector('.fl-name').title, shown: p.querySelector('.fl-name').textContent, said: p.querySelector('.fm-said-words').title, made: p.querySelectorAll('.fl-list b, .fl-list img, .fm-said b, .fm-said img').length, ran: window.__ran || 0 };
})()`);
check('a rule\'s name that holds markup is shown as its letters, in its row and in the head\'s line: no element is made of it and nothing of it runs',
  got.name === '<b>Bold</b><img src=x onerror="window.__ran=1">' && got.shown.startsWith('<b>Bold</b>') && got.said.startsWith('<b>Bold</b><img src=x onerror="window.__ran=1"> is off in') && got.made === 0 && got.ran === 0, got);
await page.key('Escape');

// ---------- Enter twice on More's row ----------
// No rule folds here and one that is off would: the list opens with its
// cursor on that rule, where Enter turns it on. An Enter typed with the
// Enter on More's row does nothing there.
show('one');
model.rules[0].on = false;
await page.open(s.url);
await until(() => js("!!document.querySelector('#thread article.msg')"));
await sleep(200);
await sel(ids[1]);
await page.key('M');
await until(menu);
for (let i = 0; i < 30 && (await menu()).at !== 'Folded in this thread…'; i++) await page.key('j');
got = { at: (await menu()).at, turns: sent('set-fold-rule-on').length };
await notes();
const moreAt = (await js('performance.now()')) + 30;
await page.key('Enter', { unseen: true, at: moreAt });
await page.key('Enter', { unseen: true, at: moreAt + 120 });
await opens();
await sleep(200);
l = await list();
got = { ...got, rows: l?.rows, cursor: l?.at, turned: sent('set-fold-rule-on').length, notes: await notes() };
check('Enter on More\'s "Folded in this thread…" and Enter again 120 ms later open the list on the rule that is off and turn nothing on: a note says to look, then press Enter again',
  got.at === 'Folded in this thread…' && got.cursor === `rule:${REVIEW}` && got.turned === got.turns && got.notes === '“Folded in this thread” just ran. Look, then press Enter again.', got);
await page.key('Escape');

// ---------- Enter pressed twice on the dialog's Save ----------
// The dialog saves and the list comes back with its cursor on the saved
// rule, where Enter turns a rule off: an Enter typed with the one that
// saved, or right after a press on Save, is no press on that rule.
await load('story');
await page.click('#head .fm-part');
await opens();
await page.key('e');
await until(async () => (await dialog())?.count);
await sleep(450);
got = { saves: sent('save-fold-rule').length, turns: sent('set-fold-rule-on').length };
await notes();
let listBack = page.whenTrue("slk.top()?.name === 'fold-list'");
await page.key('Enter', { unseen: true, at: (await js('performance.now()')) + 30 });
let listBackAt = await listBack;
await page.key('Enter', { unseen: true, at: listBackAt + 30 });
await sleep(300);
got = { back: listBackAt != null, saved: sent('save-fold-rule').length - got.saves, turned: sent('set-fold-rule-on').slice(got.turns).map((p) => [p.rule_id, p.on]), notes: await notes(), top: await top(), at: (await list())?.at };
check('Enter on the dialog\'s Save and Enter again 30 ms after the list came back save the rule once and turn no rule: a note says to look, then press Enter again',
  got.back && got.saved === 1 && !got.turned.length && got.notes === '“Save rule” just ran. Look, then press Enter again.' && got.top === 'fold-list' && got.at === `rule:${REVIEW}`, got);
await page.key('e');
await until(async () => (await dialog())?.count);
await sleep(450);
got = { saves: sent('save-fold-rule').length, turns: sent('set-fold-rule-on').length };
await notes();
listBack = page.whenTrue("slk.top()?.name === 'fold-list'");
await page.click('.fd-panel .fd-save');
listBackAt = await listBack;
await page.key('Enter', { unseen: true, at: listBackAt + 30 });
await sleep(300);
got = { back: listBackAt != null, saved: sent('save-fold-rule').length - got.saves, turned: sent('set-fold-rule-on').slice(got.turns).map((p) => [p.rule_id, p.on]), notes: await notes(), top: await top() };
check('a press on Save and Enter 30 ms after the list came back turn no rule either, and the same note says so',
  got.back && got.saved === 1 && !got.turned.length && got.notes === '“Save rule” just ran. Look, then press Enter again.' && got.top === 'fold-list', got);
await sleep(450);
await page.key('Enter');
await until(async () => (await list())?.said.startsWith('Review updates is off'));
check('Enter after a look turns the rule off as ever', sent('set-fold-rule-on').at(-1)?.rule_id === REVIEW && sent('set-fold-rule-on').at(-1).on === false, sent('set-fold-rule-on').at(-1));
await page.key('Escape');

// ---------- Shift with an arrow, held ----------
await load('story');
await page.click('#head .fm-part');
await opens();
got = moves().length;
await page.key('ArrowDown', { shift: true, repeat: 8 });
await until(async () => (await order()) === 'DRCS');
await sleep(500);
check('Shift with the down arrow held down moves the rule one row, as J held does: one move is sent, whatever slk answers meanwhile', moves().length === got + 1 && (await order()) === 'DRCS', [moves().slice(got), await order()]);
await page.key('Escape');

// ---------- A rule carried out of the rows in view ----------
await load('nine');
await page.click('#head .fm-part');
await opens();
for (let i = 0; i < 6; i++) await page.key('j');
// inView says whether the cursor's row stands whole inside the list's
// own box, and which row of the list it is.
const inView = () => js(`(() => {
  const l = document.querySelector('#fold-list .fl-list').getBoundingClientRect(), at = document.querySelector('#fold-list .fl-row.at'), r = at.getBoundingClientRect();
  return { nth: [...document.querySelectorAll('#fold-list .fl-row')].indexOf(at) + 1, whole: r.top >= l.top - 1 && r.bottom <= l.bottom + 1, row: [Math.round(r.top), Math.round(r.bottom)], list: [Math.round(l.top), Math.round(l.bottom)] };
})()`);
got = [await inView()];
await page.key('J');
await until(async () => (await inView()).nth === 8);
await sleep(150);
got.push(await inView());
await page.key('J');
await until(async () => (await inView()).nth === 9);
await sleep(150);
got.push(await inView());
check('with nine rules, the seventh carried down twice with J stays in view: the list scrolls with the row the cursor is on, which is whole in it as the eighth and as the ninth', got[0].nth === 7 && got[0].whole && got[1].nth === 8 && got[1].whole && got[2].nth === 9 && got[2].whole, got);
await page.key('Escape');

// ---------- A drag in the slk look ----------
// The line and the chip are the drag's own (dragrows.js), in either
// look: this part runs in the slk look whatever the run's is.
s.settings['page.look'] = 'slk';
await load('story');
await page.click('#head .fm-part');
await opens();
{
  const [c, sd] = [await box(row(CHECKS)), await box(row(STANDUP))];
  const at = await mid(`${row(REVIEW)} .fl-name`);
  const to = [at[0] + 30, Math.round((c[3] + sd[1]) / 2)];
  const laid = await drag(at, to, { during: () => js(`(() => {
    const line = document.querySelector('.pn-dropline'), chip = document.querySelector('.pn-dragchip');
    const b = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); };
    return { look: document.documentElement.dataset.look, line: getComputedStyle(line).position, chip: getComputedStyle(chip).position, lineAt: b(line), chipAt: b(chip), page: document.scrollingElement.scrollHeight, window: innerHeight, cursor: getComputedStyle(document.body).cursor };
  })()`) });
  check('in the slk look a held row has its line and its chip laid over the page as in the T3 look: both are fixed, the line between the two rows, the chip by the pointer, the pointer a closed hand, and the page is no taller than the window',
    laid.look === 'slk' && laid.line === 'fixed' && laid.chip === 'fixed' && laid.lineAt[1] >= c[3] - 3 && laid.lineAt[3] <= sd[1] + 3 && laid.lineAt[3] - laid.lineAt[1] <= 3
    && Math.abs(laid.chipAt[1] - to[1]) <= 40 && laid.chipAt[0] >= to[0] && laid.chipAt[0] - to[0] <= 40 && laid.page <= laid.window && laid.cursor === 'grabbing', { laid, to, c, sd });
  await until(async () => (await order()) === 'DCRS');
  check('and the release there moves the rule', (await order()) === 'DCRS', await order());
}
await page.key('Escape');
delete s.settings['page.look'];

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=thread
