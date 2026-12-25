// The list of the rules that fold messages here (foldlist.js): a press
// on the count in a thread's header opens it under the count. A row
// shows or folds its rule's messages in this thread alone; its button
// turns the rule off or on wherever it reaches, and says how far. The
// thread and the rules are the ones slk draws for the lists' story
// (internal/gui, TestFoldListFixtures); foldlists/story.mjs is the
// stub's slk. Run on lib.mjs's stub and headless Chrome; every person
// and message is invented.
//
//   node tools/pagetest/foldlist.mjs   (tools/page-test.sh runs every check)
import { browser, check, done, sleep } from './lib.mjs';
import { story, REVIEW, DEPLOY, CHECKS, STANDUP, HARBOR } from './foldlists/story.mjs';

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
// its box ('[x]' checked, '[ ]' empty, none for a rule that is off),
// its name, what it does here and how far it reaches; at is the stop the
// cursor is on and buttons what that row offers.
const list = () => js(`(() => {
  const p = document.getElementById('fold-list');
  if (!p || p.hidden) return null;
  const vis = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const said = p.querySelector('.fl-head .fm-said');
  return {
    title: p.querySelector('.fl-title').textContent,
    said: vis(said) ? said.querySelector('.fm-said-words').textContent + (said.querySelector('.fm-said-undo') ? ' | ' + said.querySelector('.fm-said-undo').textContent : '') : '',
    rows: [...p.querySelector('.fl-list').children].map((e) => (e.matches('.fl-off-head') ? '-- ' + e.textContent
      : [e.matches('.fl-off') ? '' : e.querySelector('.fl-box.on') ? '[x]' : '[ ]', e.querySelector('.fl-name').textContent, e.querySelector('.fl-n').textContent, vis(e.querySelector('.fl-reach')) ? e.querySelector('.fl-reach').textContent : ''].filter(Boolean).join(' '))),
    at: p.querySelector('.at')?.dataset.stop || '',
    lit: p.querySelectorAll('.at').length,
    buttons: [...p.querySelectorAll('.fl-btn')].filter(vis).map((b) => b.textContent).join(' | '),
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
// notes is the notes the page showed since it was last asked (the first
// asking after a load starts the count).
const notes = () => js(`(() => {
  if (slk.toast.kept) return slk.toast.kept.splice(0).join(' | ');
  const own = slk.toast;
  slk.toast = (...a) => { slk.toast.kept.push(a[0]); return own(...a); };
  slk.toast.kept = [];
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
check('a press on the count opens the list of the rules that fold here: each rule with a check, how many it folds and how far it reaches, then the rule that is off under "Turned off" with no box and what it would fold',
  l?.title === 'Folded in this thread' && JSON.stringify(l.rows) === JSON.stringify([
    '[x] Review updates 10 folded · rule for #dock-scheduler', '[x] Deploy notices 2 folded · rule for every channel', '[x] Check results 3 folded · rule for this thread',
    '-- Turned off', 'Standup reminders would fold 2 · rule for every channel']), l);
check('under the rules are "New rule…" with n, and "All rules…"', l?.items === 'New rule…n | All rules…', l?.items);
check('the cursor is on the first rule, the one lit row, which shows "Edit rule" and "Turn off rule"', l?.at === `rule:${REVIEW}` && l.lit === 1 && l.buttons === 'Edit rule | Turn off rule', l);
check('it is the page\'s top layer, and the count says its list is open', (await top()) === 'fold-list' && (await chip()).open === 'true', [await top(), await chip()]);
let line = await hints();
check('the key line says what Enter does here and how far o reaches: ↵ Show here, o Turn off in #dock-scheduler, V Show folded, e Edit rule, j k Move, Esc Close',
  line.join(' / ') === '↵ Show here / o Turn off in #dock-scheduler / V Show folded / e Edit rule / jk Move / Esc Close', line);
got = await keysPart();
check('the key line names the list by its own heading, whole: "Folded in this thread"', got.text === 'Folded in this thread' && got.whole, got);
got = { ...(await marked('#fold-list .fl-row.at')), want: await fillOf() };
check('the cursor\'s row has the page\'s own mark: the bar at its left over the fill', got.bar && got.fill === got.want, got);
got = { pop: await box('#fold-list'), chip: await box('#head .fm-chip') };
const underCount = got.pop;
check('the list stands under the count, its right edge at the count\'s', Math.abs(got.pop[2] - got.chip[2]) <= 1 && got.pop[1] >= got.chip[3] && got.pop[1] - got.chip[3] <= 8, got);
got = await js(`[...document.querySelectorAll('#fold-list .fl-row')].map((r) => [r.querySelector('.fl-name').title, r.querySelector('.fl-onoff').title, r.querySelector('.fl-main').title].join(' | '))`);
check('each name\'s title is the whole name, and each button\'s title says how far the change reaches before the press',
  got[0] === 'Review updates | Turn off in #dock-scheduler | Show here' && got[3] === 'Standup reminders | Turn on in every channel | Turn on in every channel', got);
await page.shot('foldlist-open-1440.png');

// The cursor follows the mouse when the mouse moves, so one row is lit.
await page.mouse(...(await mid(`${row(DEPLOY)} .fl-name`)));
await until(async () => (await list()).at === `rule:${DEPLOY}`);
l = await list();
line = await hints();
check('the mouse on the second row takes the cursor there: that row alone is lit and has the buttons, and the key line says o Turn off in every channel',
  l.at === `rule:${DEPLOY}` && l.lit === 1 && line.includes('o Turn off in every channel'), [l, line]);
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
// slk takes no request from here to release(): what Enter and V do
// here is done on the press, with nothing asked of slk.
const before = await picked();
hold();
await page.key('Enter');
await until(async () => (await chip()).count !== '15 folded');
l = await list();
got = await chip();
let now = await rows();
check('Enter on a rule shows its messages whole here and leaves the list open: its box is empty and it reads "10 shown"', l?.rows[0] === '[ ] Review updates 10 shown · rule for #dock-scheduler' && l.at === `rule:${REVIEW}`, l);
check('the count says both, and its word is still Show', got.count === '5 folded · 10 shown' && got.word === 'Show', got);
check('in the thread the review\'s updates are whole and the other rules\' messages are still folded', count(now, /^msg Claude \[reviewing/) === 11 && now.includes('run Check results | 2 messages') && count(now, /^line Deploy notices/) === 2, now);
check('the key line\'s first hint is now ↵ Fold here', (await hints())[0] === '↵ Fold here', await hints());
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
check('V in the list shows every rule\'s messages: each row reads "shown" with an empty box, the list stays open, and the key line offers V Fold shown',
  l?.rows.slice(0, 3).every((r) => r.startsWith('[ ]') && r.includes(' shown ')) && (await hints()).includes('V Fold shown'), [l, await hints()]);
await page.key('V');
await until(async () => (await chip()).word === 'Show');
check('V again folds them', (await list())?.rows.slice(0, 3).every((r) => r.startsWith('[x]')), await list());

// ---------- Off and on ----------
const offAt = await box(`${row(REVIEW)} .fl-onoff`);
hold();
await page.key('o');
await page.key('o');
await sleep(200);
l = await list();
check('o asks slk, and the row changes when slk answers: until then it stands as it was, and a second o on the same rule asks nothing more',
  sent('set-fold-rule-on').length === 1 && l.rows[0] === '[x] Review updates 10 folded · rule for #dock-scheduler' && l.said === '', [sent('set-fold-rule-on'), l]);
release();
await until(async () => (await list())?.said);
await sleep(150);
l = await list();
check('o turns the cursor\'s rule off: slk is told which rule, in the workspace the list was drawn for',
  JSON.stringify(sent('set-fold-rule-on').map((p) => [p.team, p.rule_id, p.on])) === JSON.stringify([[HARBOR, REVIEW, false]]), sent('set-fold-rule-on'));
check('the row has not moved: it is still first, with no box, and reads "Off · would fold 10"; the rule under "Turned off" has no "Off ·"',
  JSON.stringify(l.rows) === JSON.stringify(['Review updates Off · would fold 10 · rule for #dock-scheduler', '[x] Deploy notices 2 folded · rule for every channel', '[x] Check results 3 folded · rule for this thread',
    '-- Turned off', 'Standup reminders would fold 2 · rule for every channel']) && l.at === `rule:${REVIEW}`, l);
check('the list\'s head says how far that went, with Undo: "Review updates is off in #dock-scheduler"', l.said === 'Review updates is off in #dock-scheduler | Undou', l.said);
check('its button is "Turn on rule", where "Turn off rule" stood', l.buttons === 'Edit rule | Turn on rule' && JSON.stringify(await box(`${row(REVIEW)} .fl-onoff`)) === JSON.stringify(offAt), [l.buttons, offAt, await box(`${row(REVIEW)} .fl-onoff`)]);
check('the count is 5 folded', (await chip()).count === '5 folded', await chip());
line = await hints();
check('the key line: ↵ Turn on in #dock-scheduler first, then u Undo, and no o, which does the same as ↵', line[0] === '↵ Turn on in #dock-scheduler' && line[1] === 'u Undo' && !line.some((h) => h.startsWith('o ')), line);
check('no toast stands beside the list for it', (await toast()) === '', await toast());
await page.shot('foldlist-turned-off-1440.png');
// A second press in the same spot lands on "Turn on rule" of the same rule.
await page.untilClickActs([(offAt[0] + offAt[2]) / 2, (offAt[1] + offAt[3]) / 2]);
await page.mouse((offAt[0] + offAt[2]) / 2, (offAt[1] + offAt[3]) / 2, true);
await until(async () => (await list())?.said.startsWith('Review updates is on'));
l = await list();
check('a press where "Turn off rule" stood turns the same rule on again: the row has its check and "10 folded", and the head says "Review updates is on in #dock-scheduler"',
  sent('set-fold-rule-on').at(-1)?.on === true && sent('set-fold-rule-on').at(-1).rule_id === REVIEW && l.rows[0] === '[x] Review updates 10 folded · rule for #dock-scheduler' && l.said === 'Review updates is on in #dock-scheduler | Undou', [sent('set-fold-rule-on').at(-1), l]);
await page.key('o');
await until(async () => (await list())?.said.startsWith('Review updates is off'));
await keyActs('#fold-list .fm-said-undo');
await notes();
const undoWas = await js("[document.querySelector('#fold-list .fm-said-undo').dataset.change, slk.identity(document.querySelector('#fold-list .fm-said-undo'))]");
const nextUndo = page.whenTrue("document.querySelector('#fold-list .fm-said-words')?.textContent.startsWith('Review updates is on')");
await page.key('u');
const nextUndoAt = await nextUndo;
await until(async () => (await list())?.rows[0].startsWith('[x]'));
l = await list();
check('u takes the last change back and the head names the change before it, which the next u takes back: the rule is on, and the head says "is on" with Undo',
  JSON.stringify(sent('undo-fold-rule').map((p) => p.change)) === '[3]' && l.rows[0].startsWith('[x] Review updates 10 folded') && l.said === 'Review updates is on in #dock-scheduler | Undou', [sent('undo-fold-rule'), l]);
got = await js("[document.querySelector('#fold-list .fm-said-undo').dataset.change, slk.identity(document.querySelector('#fold-list .fm-said-undo'))]");
check('the Undo that shows now carries the number of the change it takes back, so it is another control than the Undo before it', got[0] === '2' && undoWas[0] === '3' && got[1] !== undoWas[1], [undoWas, got]);
await page.key('u', { unseen: true, at: nextUndoAt + 100 });
await sleep(150);
got = await notes();
check('a second u 100 ms after the head changed takes nothing back: one change was undone, and a note says to read the line first',
  JSON.stringify(sent('undo-fold-rule').map((p) => p.change)) === '[3]' && got === 'That line just changed. Read it, then press u again.', [sent('undo-fold-rule'), got]);
await keyActs('#fold-list .fm-said-undo');
await page.key('u');
await until(async () => (await list())?.rows[0].startsWith('Review updates Off'));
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
check('that row opens the list, and the rule turned off is now under "Turned off", above the other, without "Off ·"',
  JSON.stringify(l?.rows) === JSON.stringify(['[x] Deploy notices 2 folded · rule for every channel', '[x] Check results 3 folded · rule for this thread', '-- Turned off',
    'Review updates would fold 10 · rule for #dock-scheduler', 'Standup reminders would fold 2 · rule for every channel']) && l.at === `rule:${DEPLOY}`, l);
await page.shot('foldlist-reopened-1440.png');
await page.key('j');
await page.key('j');
line = await hints();
check('on a rule that is off the key line reads ↵ Turn on in #dock-scheduler, with no o beside it', (await list()).at === `rule:${REVIEW}` && line[0] === '↵ Turn on in #dock-scheduler' && !line.some((h) => h.startsWith('o ')), line);
await page.key('Enter');
await until(async () => (await list())?.rows[3].startsWith('[x]'));
l = await list();
check('Enter there turns the rule on where it stands: it stays under "Turned off" until the list opens again, with its check and what it folds',
  sent('set-fold-rule-on').at(-1)?.on === true && l.rows[2] === '-- Turned off' && l.rows[3] === '[x] Review updates 10 folded · rule for #dock-scheduler' && (await chip()).count === '15 folded', [l, await chip()]);
await page.key('j');
await page.key('o');
await until(async () => (await list())?.rows[4].startsWith('[x]'));
check('o on the other rule that is off turns it on too', sent('set-fold-rule-on').at(-1)?.rule_id === STANDUP && sent('set-fold-rule-on').at(-1).on === true && (await list()).rows[4] === '[x] Standup reminders 2 folded · rule for every channel' && (await chip()).count === '17 folded', [await list(), await chip()]);
await keyActs('#fold-list .fm-said-undo');
await page.key('u');
await until(async () => (await chip()).count === '15 folded');

// ---------- A message arrives ----------
await page.key('k');
await page.key('k');
const stood = await js(`[...document.querySelectorAll('#fold-list .fl-row')].map((r) => Math.round(r.getBoundingClientRect().top))`);
model.arrived = true;
s.push('thread', { by: '' });
await until(async () => (await chip()).count === '16 folded');
l = await list();
check('a review update that arrives while the list is open moves the numbers where they are: the count reads 16 folded and the row 11 folded; no row moved and the cursor stayed',
  l?.rows[3] === '[x] Review updates 11 folded · rule for #dock-scheduler' && l.at === `rule:${CHECKS}`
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

// ---------- One rule, and its last rule turned off ----------
await load('one');
got = await chip();
check('a thread one rule folds: the count is 10 folded', got?.count === '10 folded' && got.word === 'Show', got);
await page.click('#head .fm-part');
await opens();
check('its list has the one rule and no "Turned off"', JSON.stringify((await list()).rows) === JSON.stringify(['[x] Review updates 10 folded · rule for #dock-scheduler']), await list());
await page.shot('foldlist-one-rule-1440.png');
await page.key('o');
await until(async () => (await list())?.said);
got = await chip();
l = await list();
check('with its last rule turned off the count stays, as "0 folded" with no word beside it, and the list is still open with the rule in place, off',
  got?.count === '0 folded' && got.word === '' && JSON.stringify(l.rows) === JSON.stringify(['Review updates Off · would fold 10 · rule for #dock-scheduler']), [got, l]);
await page.shot('foldlist-last-off-1440.png');
await page.key('Escape');
await until(async () => !(await list()));
got = await chip();
check('the list closed, the count still reads "0 folded", and the thread\'s key line has no V: there is nothing to show', got?.count === '0 folded' && !(await hints()).some((h) => h.startsWith('V ')), [got, await hints()]);
await page.shot('foldlist-only-off-1440.png');
await page.click('#head .fm-part');
await opens();
l = await list();
check('it opens the list, where the rule stands under "Turned off" and Enter turns it on again', JSON.stringify(l.rows) === JSON.stringify(['-- Turned off', 'Review updates would fold 10 · rule for #dock-scheduler']) && (await hints())[0] === '↵ Turn on in #dock-scheduler', [l, await hints()]);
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
  check(`at ${w} wide the key line says the reach whole: o Turn off in #north-terminal-reefer-operations`, line.includes('o Turn off in #north-terminal-reefer-operations'), line);
  got = await js(`[...document.querySelectorAll('#fold-list .fl-name')].map((e) => e.title)`);
  check(`at ${w} wide a cut name's title is the whole name`, got[0] === 'Reefer temperature alarms that cleared on their own' && got[3] === 'Shift handover summaries for the night crew', got);
  // The head's line with a long name: the name gives way, the rest and
  // Undo stay whole, and the head stays one line.
  const headWas = await box('#fold-list .fl-head');
  await page.key('k');
  await page.key('k');
  await page.key('o');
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
await page.key('o');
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

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
