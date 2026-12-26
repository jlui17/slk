// All rules (foldall.js): one dialog that lists every rule of Folded
// messages in one list, in the reader's order, and turns one off and on,
// edits, removes, moves and makes one. Settings has one row that opens it. The
// rules are the 31 slk draws for the lists' story (internal/gui,
// TestFoldListFixtures); foldlists/story.mjs is the stub's slk. Run on
// lib.mjs's stub and headless Chrome; every person and message is
// invented.
//
//   node tools/pagetest/foldall.mjs   (tools/page-test.sh runs every check)
import { browser, check, done, sleep } from './lib.mjs';
import { story, REVIEW, HARBOR } from './foldlists/story.mjs';
import { dragging } from './foldlists/drag.mjs';

const { s, model, show, sent, hold, release, rename } = await story('all');
const page = await browser({ width: 1440, height: 820 });
const { js } = page;
const { drag, held } = dragging(page);
await page.open(s.url);

const until = async (fn, ms = 6000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
async function load(scene) {
  show(scene);
  await page.open(s.url);
  await until(() => js("!!document.querySelector('#thread article.msg')"));
  await sleep(200);
}
const hints = () => js("[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim())");
const top = () => js("slk.top()?.name || ''");
const chip = () => js("document.querySelector('#head .fm-chip .fm-count')?.textContent || ''");
// all is the dialog as it reads, null while it is closed: lines is each
// rule (its name, what it matches, Off or On) and any other line of the
// list as its words; where is where each rule's row says it reaches; at
// is the rule the cursor is on, and buttons what that row shows.
const all = () => js(`(() => {
  const p = document.querySelector('.fa-shade');
  if (!p || p.hidden) return null;
  const vis = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const said = p.querySelector('.fa-head .fm-said');
  const at = p.querySelector('.fa-list .fa-row.at');
  return {
    title: p.querySelector('#fa-title').textContent,
    count: p.querySelector('.fa-count').textContent,
    said: vis(said) ? said.querySelector('.fm-said-words').textContent + (said.querySelector('.fm-said-undo') ? ' | ' + said.querySelector('.fm-said-undo').textContent : '') : '',
    lines: [...p.querySelector('.fa-list').children].map((e) => (!e.matches('.fa-row') ? e.textContent
      : [e.querySelector('.fa-name').textContent, e.querySelector('.fa-says').textContent, e.querySelector('.fa-sw [aria-pressed="true"]').textContent].join(' | '))),
    where: [...p.querySelectorAll('.fa-list .fa-row')].map((e) => e.querySelector('.fa-where')?.textContent ?? null),
    cols: [...p.querySelectorAll('.fa-cols > *')].map((e) => e.textContent).filter(Boolean).join(' | '),
    at: at?.querySelector('.fa-name').textContent || '',
    lit: [...p.querySelectorAll('.fa-list .fa-row')].filter((r) => getComputedStyle(r).backgroundColor !== 'rgba(0, 0, 0, 0)').length,
    shows: [...p.querySelectorAll('.fa-list .fa-row')].filter((r) => vis(r.querySelector('.fa-do button'))).length,
    buttons: [...p.querySelectorAll('.fa-do button')].filter(vis).map((b) => b.textContent).join(' | '),
    finding: p.querySelector('.fa-panel').matches('.fa-finding'),
    field: vis(p.querySelector('.fa-q')) ? p.querySelector('.fa-q').value : null,
    focus: document.activeElement?.className || '',
  };
})()`);
const opens = () => until(async () => (await top()) === 'fold-all');
const rules = (a) => a.lines;
const names = (a) => a.lines.map((x) => x.split(' | ')[0]);
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
const moves = () => sent('move-fold-rule').map((p) => [p.rule_id, p.before]);
const toast = () => js("(() => { const t = document.getElementById('fm-toast'); return t && !t.hidden && t.getClientRects().length ? t.querySelector('.t b').textContent + (t.querySelector('.fm-undo').hidden ? '' : ' | Undo') : ''; })()");
const keyActs = (sel) => until(() => js(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); return !!b && slk.keyStill(b, performance.now()); })()`));
const mid = (sel) => js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()`);
const box = (sel) => js(`(() => { const r = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect(); return r ? [r.left, r.top, r.right, r.bottom].map(Math.round) : null; })()`);
// rowOf is the selector of the row of the rule named name.
const idOf = (name) => model.rules.find((r) => r.name === name)?.id;
const rowOf = (name) => `.fa-list .fa-row[data-rule="${idOf(name)}"]`;
// to moves the cursor to the rule named name, with j or k.
async function to(name) {
  const steps = await js(`(() => {
    const rows = [...document.querySelectorAll('.fa-list .fa-row')];
    return rows.findIndex((r) => r.querySelector('.fa-name').textContent === ${JSON.stringify(name)}) - rows.findIndex((r) => r.matches('.at'));
  })()`);
  for (let i = 0; i < Math.abs(steps); i++) await page.key(steps > 0 ? 'j' : 'k');
}
const dialog = () => js(`(() => {
  const p = document.querySelector('.fd-shade');
  if (!p || p.hidden) return null;
  return {
    title: p.querySelector('#fd-title').textContent, name: p.querySelector('[name="name"]').value, leave: p.querySelector('.fd-leave').textContent, count: p.querySelector('.fd-count')?.textContent || '',
    where: [...p.querySelectorAll('.fd-where button')].filter((b) => !b.hidden && b.getClientRects().length).map((b) => b.textContent).join(' | '),
  };
})()`);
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
// marked says how a row is marked: the page's bar at its left, and its
// fill; fillOf is the page's fill for the cursor's row.
const marked = (q) => js(`(() => { const c = getComputedStyle(document.querySelector(${JSON.stringify(q)})); return { bar: c.backgroundImage.includes('gradient'), fill: c.backgroundColor }; })()`);
const fillOf = () => js("(() => { const p = document.createElement('i'); p.style.background = 'var(--keys-fill)'; document.body.append(p); const c = getComputedStyle(p).backgroundColor; p.remove(); return c; })()");
// cutRight: text is whole, or a start of whole with the ellipsis right
// after a letter of it.
const cutRight = (text, whole) => text === whole || (text.endsWith('…') && whole.startsWith(text.slice(0, -1)) && !/\s…$/.test(text));
let a, got, line;
await page.timedPresses();

// ---------- One lit row ----------
// The mouse's first move since the page loaded has no place it came
// from, so the cursor does not follow it (page.js, slk.pointerMoved):
// the row under the pointer then shows nothing, and the one lit row is
// the cursor's, which the keys act on.
await page.asReader('slk.foldall.open()');
await opens();
await page.mouse(...(await mid(`${rowOf('Check results')} .fa-name`)));
await sleep(200);
a = await all();
line = await hints();
check('the pointer comes to rest on the third row with the cursor on the first: one row is lit and has Edit and Remove, the cursor\'s, and the key line speaks for it',
  a.at === 'Review updates' && a.lit === 1 && a.shows === 1 && a.buttons === 'Edit | Remove' && line[0] === '↵ Turn off in #dock-scheduler', [a.at, a.lit, a.shows, a.buttons, line]);
// The mouse moves on, to a rule of another reach: the cursor follows.
await page.mouse(...(await mid(`${rowOf('Crane telemetry')} .fa-name`)));
await until(async () => (await all()).at === 'Crane telemetry');
a = await all();
line = await hints();
check('the mouse moved to a rule of #crane-ops takes the cursor there: that row alone is lit and has the buttons, and the key line says ↵ Turn off in #crane-ops',
  a.at === 'Crane telemetry' && a.lit === 1 && a.shows === 1 && line[0] === '↵ Turn off in #crane-ops', [a.at, a.lit, a.shows, line]);
await page.shot('foldall-hover-other-reach-1440.png');
await page.key('e');
await until(async () => (await dialog())?.name);
check('e then opens the dialog of the rule under the mouse, the lit one', (await dialog())?.name === 'Crane telemetry', await dialog());
await page.key('Escape');
await opens();
await page.key('Escape');
await until(async () => (await top()) === '');
await page.mouse(5, 5);

// ---------- The list ----------
check('the thread behind has its count', (await chip()) === '15 folded', await chip());
await page.asReader("slk.runnable().at(-1).rows.find((r) => r.label === 'Open all Folded messages rules').run()");
await opens();
a = await all();
check('"Open all Folded messages rules" in the list of actions opens all rules: its title, "Folded messages" beside it, and how many rules there are and how many are on',
  a?.title === 'All rulesFolded messages' && a.count === '31 rules · 28 on' && (await top()) === 'fold-all', a);
check('the rules stand in one list with no heading between them, in the order he gave them, which is the order they were made in until he moves one: a rule that is off stands in its place among those that are on',
  same(names(a).slice(0, 8), model.rules.slice(0, 8).map((r) => r.name)) && same(names(a).slice(0, 5), ['Review updates', 'Deploy notices', 'Check results', 'Standup reminders', 'Calendar digests'])
  && same(names(a), model.rules.map((r) => r.name)) && rules(a).length === 31 && (await js("document.querySelectorAll('.fa-list > :not(.fa-row)').length")) === 0, rules(a).slice(0, 8));
check('a row is the rule\'s name, what it matches in a few words, and Off or On',
  same(rules(a).slice(0, 4), ['Review updates | sender starts with “Claude [reviewing” · from an app | On', 'Deploy notices | sender is “Deploy notices” · from an app | On',
    'Check results | sender is “Check results” · from an app | On', 'Standup reminders | sender is “Standup bot” · from an app | Off']), rules(a).slice(0, 4));
check('each row says where its rule reaches, under the heading "Where": every channel, its channel, or its channel and its thread, named by its title, or by the day it started where slk has no title',
  a.cols === 'Rule | Folds a message when | Where' && same(a.where.slice(0, 4), ['#dock-scheduler', 'Every channel', '#dock-scheduler › Berth planner: move slot conflict checks to the server', 'Every channel']) && a.where[13] === '#crane-ops'
  && same(a.where.slice(28, 30), ['#deploys › Planner database: nightly backups', '#crane-ops › Crane 4: hoist brake']) && /^#yard-ops › started \w+ \d+, 2025$/.test(a.where[30] || ''), [a.cols, a.where]);
check('two rules of one sender differ early, in what is not cut',
  rules(a).includes('Customs holds | sender is “Customs feed” · text starts with “Holds today” · from an app | On') && rules(a).includes('Customs releases | sender is “Customs feed” · text starts with “Released” · from an app | On'), rules(a).filter((r) => r.startsWith('Customs')));
check('the cursor is on the first rule, the one lit row, which shows Edit and Remove', a.at === 'Review updates' && a.lit === 1 && a.buttons === 'Edit | Remove', a);
got = { ...(await marked('.fa-list .fa-row.at')), want: await fillOf(), part: await keysPart() };
check('the cursor\'s row has the page\'s own mark, the bar at its left over the fill, and the key line names the dialog by its title, whole: "All rules"', got.bar && got.fill === got.want && got.part.text === 'All rules' && got.part.whole, got);
line = await hints();
check('the key line: ↵ Turn off in #dock-scheduler, e Edit, D Remove, K J Move rule, n New rule, / Find, j k Move, Esc Close', line.join(' / ') === '↵ Turn off in #dock-scheduler / e Edit / D Remove / KJ Move rule / n New rule / / Find / jk Move / Esc Close', line);
got = await js(`(() => {
  const r = document.querySelector(${JSON.stringify(rowOf('Calendar digests'))});
  return { name: r.querySelector('.fa-name').title, says: r.querySelector('.fa-says').title, panel: Math.round(document.querySelector('.fa-panel').getBoundingClientRect().width) };
})()`);
check('a name\'s title is the whole name, what it matches has slk\'s whole sentence for a title, and the dialog is 960 wide',
  got.name === 'Calendar digests' && got.says === 'The sender\'s name is exactly “Calendar” and it is from an app, in every channel.' && got.panel === 960, got);
await page.shot('foldall-list-1440.png');

await page.mouse(5, 5);
await page.mouse(...(await mid(`${rowOf('Out of office replies')} .fa-name`)));
await until(async () => (await all()).at === 'Out of office replies');
a = await all();
check('the mouse on the sixth row takes the cursor there: one row is lit, and it shows Edit and Remove', a.at === 'Out of office replies' && a.lit === 1 && a.buttons === 'Edit | Remove', a);
await page.shot('foldall-hover-1440.png');
await page.key('k');
check('with the mouse at rest there, k still moves the cursor', (await all()).at === 'Calendar digests', (await all()).at);

await to('Backup finished');
line = await hints();
check('on a rule of another thread the key line names that thread: ↵ Turn off in the thread “Planner database: nightly…”', line[0] === '↵ Turn off in the thread “Planner database: nightly…”', line);
got = await js(`(() => { const l = document.querySelector('.fa-list').getBoundingClientRect(), r = document.querySelector('.fa-list .fa-row.at').getBoundingClientRect(); return r.top >= l.top && r.bottom <= l.bottom; })()`);
check('the cursor\'s row is scrolled into view as j moves it', got === true, got);
await page.shot('foldall-other-thread-1440.png');
await page.key('G');
check('a key all rules has no use for does nothing', (await top()) === 'fold-all' && (await all()).at === 'Backup finished', await all());

// ---------- Find ----------
const headAt = async () => [await box('.fa-new'), await box('.fa-close')];
const headStood = await headAt();
await page.mouse(5, 5);
await page.key('/');
a = await all();
line = await hints();
check('/ gives the keys to the field: it says so with its edge, no row is lit, and the key line offers ↵ To the list alone', a.finding && a.focus === 'fa-q' && a.lit === 0 && line.join(' / ') === '↵ To the list', [a.finding, a.focus, a.lit, line]);
await page.type('deploy');
a = await all();
line = await hints();
check('"deploy" finds rules by name, by sender and by channel: 6 of 31, in his order, and the key line is ↵ To the list, Esc Clear',
  a.count === '6 of 31' && JSON.stringify(rules(a).map((r) => r.split(' | ')[0])) === JSON.stringify(['Deploy notices', 'Staging deploys', 'Rollback alerts', 'Build finished', 'Canary reports', 'Backup finished'])
  && line.join(' / ') === '↵ To the list / Esc Clear', [a.count, rules(a), line]);
got = await js(`[...document.querySelectorAll('.fa-head kbd')].map((k) => getComputedStyle(k).visibility).join()`);
check('while the field has the keys the header shows no n and no Esc, and New rule and Close stand where they stood', got === 'hidden,hidden' && JSON.stringify(await headAt()) === JSON.stringify(headStood), [got, await headAt(), headStood]);
await page.shot('foldall-find-1440.png');
await page.mouse(...(await mid(`${rowOf('Rollback alerts')} .fa-name`)));
await sleep(150);
a = await all();
check('the mouse on a row there lights it and shows its Edit and Remove for a press, and takes no key from the field: the key line is unchanged',
  a.lit === 1 && a.buttons === 'Edit | Remove' && a.focus === 'fa-q' && (await hints()).join(' / ') === '↵ To the list / Esc Clear', [a, await hints()]);
await page.shot('foldall-find-hover-1440.png');
await page.type('s');
check('a letter typed then still goes to the field', (await all()).field === 'deploys', (await all()).field);
await page.key('Backspace');
await page.mouse(5, 5);
await js("document.querySelector('.fa-q').select()");
await page.type('zebra');
a = await all();
line = await hints();
check('with nothing found it says so, counts 0 of 31, and the key line shows only Esc Clear', a.count === '0 of 31' && JSON.stringify(a.lines) === JSON.stringify(['No rule matches “zebra”.']) && line.join(' / ') === 'Esc Clear', [a, line]);
await page.shot('foldall-find-none-1440.png');
await page.key('Enter');
check('Enter there does nothing: the keys stay in the field', (await all()).focus === 'fa-q' && (await top()) === 'fold-all', await all());
await page.key('Tab');
got = [(await all()).focus];
await page.key('Tab');
got.push((await all()).focus);
await page.key('Tab');
got.push((await all()).focus);
check('Tab from the field with nothing found reaches New rule, then Close, then the field again', got[0].includes('fa-new') && got[1].includes('fa-close') && got[2] === 'fa-q', got);
await page.key('Escape');
a = await all();
check('Esc clears the field: every rule is listed again, and the keys are still in it', a.field === '' && a.count === '31 rules · 28 on' && a.focus === 'fa-q' && rules(a).length === 31, [a.field, a.count, a.focus]);
await page.key('Escape');
a = await all();
check('Esc on the empty field goes to the list, the cursor on the row it was on', !a.finding && a.at === 'Backup finished' && a.lit === 1 && (await top()) === 'fold-all', [a.finding, a.at, a.lit]);
await page.key('/');
await page.type('crane');
await page.key('Enter');
a = await all();
check('Enter in the field with rules found goes to the list, the cursor on its first rule', !a.finding && a.at === 'Crane telemetry' && JSON.stringify(rules(a).map((r) => r.split(' | ')[0])) === JSON.stringify(['Crane telemetry', 'Hoist counters', 'Wind holds', 'Brake test results']), a);
await page.key('/');
await page.key('Escape');
await page.key('Escape');

// ---------- Off and on ----------
await to('Crane telemetry');
const swAt = await box(`${rowOf('Crane telemetry')} .fa-sw`);
await page.key('o');
await until(async () => (await all()).said);
a = await all();
check('o turns the cursor\'s rule off: slk is told, its switch says Off, its name is dimmed, the count is 27 on, and the head says how far that went, with Undo',
  JSON.stringify(sent('set-fold-rule-on').map((p) => [p.team, p.rule_id, p.on])) === JSON.stringify([[HARBOR, idOf('Crane telemetry'), false]]) && rules(a).includes('Crane telemetry | sender is “Crane telemetry” · from an app | Off')
  && a.count === '31 rules · 27 on' && a.said === 'Crane telemetry is off in #crane-ops | Undou' && (await js(`document.querySelector(${JSON.stringify(rowOf('Crane telemetry'))}).matches('.fa-off')`)), [sent('set-fold-rule-on'), a.count, a.said]);
check('the row and its switch stand where they stood, and the cursor is still on it', JSON.stringify(await box(`${rowOf('Crane telemetry')} .fa-sw`)) === JSON.stringify(swAt) && a.at === 'Crane telemetry', [swAt, await box(`${rowOf('Crane telemetry')} .fa-sw`)]);
line = await hints();
check('the key line: ↵ Turn on in #crane-ops, then u Undo', line[0] === '↵ Turn on in #crane-ops' && line[1] === 'u Undo', line);
check('no toast stands beside the dialog for it', (await toast()) === '', await toast());
await page.shot('foldall-off-1440.png');
await keyActs('.fa-head .fm-said-undo');
await page.key('u');
await until(async () => (await all()).count === '31 rules · 28 on');
check('u takes it back: the rule is on, and the head says nothing more', rules(await all()).includes('Crane telemetry | sender is “Crane telemetry” · from an app | On') && (await all()).said === '' && sent('undo-fold-rule').at(-1)?.change === 1, await all());
// The pointer on the switch.
await page.click(`${rowOf('Hoist counters')} .fa-sw button:first-child`);
await until(async () => (await all()).said.startsWith('Hoist counters is off'));
a = await all();
check('a press on Off of another row turns that rule off and puts the cursor on its row', a.at === 'Hoist counters' && sent('set-fold-rule-on').at(-1)?.rule_id === idOf('Hoist counters') && sent('set-fold-rule-on').at(-1).on === false, [a.at, sent('set-fold-rule-on').at(-1)]);
got = sent('set-fold-rule-on').length;
await page.untilClickActs(await mid(`${rowOf('Hoist counters')} .fa-sw button:first-child`));
await page.click(`${rowOf('Hoist counters')} .fa-sw button:first-child`);
await sleep(200);
check('a press on Off of a rule that is off tells slk nothing', sent('set-fold-rule-on').length === got, sent('set-fold-rule-on').slice(got));
await page.untilClickActs(await mid(`${rowOf('Hoist counters')} .fa-sw button:last-child`));
await page.click(`${rowOf('Hoist counters')} .fa-sw button:last-child`);
await until(async () => (await all()).said.startsWith('Hoist counters is on'));

// ---------- Remove, twice, and Undo, twice ----------
await to('Crane telemetry');
const before = JSON.stringify(model.rules.map((r) => [r.id, r.on]));
const crane = idOf('Crane telemetry');
await page.key('D');
await until(async () => (await all()).count === '30 rules · 27 on');
a = await all();
check('D removes the cursor\'s rule with no question: slk is told, it is gone, the head says so with Undo, and the cursor is on the rule that took its place',
  sent('remove-fold-rule').length === 1 && sent('remove-fold-rule')[0].rule_id === crane && sent('remove-fold-rule')[0].team === HARBOR && a.said === 'Crane telemetry removed | Undou' && a.at === 'Hoist counters'
  && !rules(a).some((r) => r.startsWith('Crane telemetry')), [sent('remove-fold-rule'), a.said, a.at]);
await page.shot('foldall-removed-1440.png');
await keyActs('.fa-head .fm-said-undo');
await page.key('D');
await until(async () => (await all()).count === '29 rules · 26 on');
a = await all();
check('a second D removes the next rule: the head names it, and the cursor is on the rule after it', sent('remove-fold-rule').length === 2 && a.said === 'Hoist counters removed | Undou' && a.at === 'Wind holds', [a.said, a.at]);
await page.shot('foldall-removed-twice-1440.png');
await keyActs('.fa-head .fm-said-undo');
await page.key('u');
await until(async () => (await all()).count === '30 rules · 27 on');
// ringed is the rows that are ringed, by name, and the ring as drawn.
const ringed = () => js(`[...document.querySelectorAll('.fa-list .fa-row.fm-back')].map((r) => r.querySelector('.fa-name').textContent + ' ' + (getComputedStyle(r).boxShadow !== 'none')).join()`);
got = [await ringed(), await until(async () => (await ringed()) === '', 2500)];
a = await all();
check('the row Undo brought back is ringed for about a second, that row alone, and then is not; the cursor is not moved to it', got[0] === 'Hoist counters true' && got[1] && a.at === 'Wind holds', [got, a.at]);
check('u brings the second one back where it stood, and the head names the removal before it, with Undo; the cursor stays on the rule it was on: nothing slk sends moves it to another',
  a.at === 'Wind holds' && a.said === 'Crane telemetry removed | Undou' && JSON.stringify(rules(a).slice(13, 15).map((r) => r.split(' | ')[0])) === JSON.stringify(['Hoist counters', 'Wind holds']), [a.at, a.said, rules(a).slice(13, 16)]);
await page.shot('foldall-removed-undo-1440.png');
await keyActs('.fa-head .fm-said-undo');
await page.key('u');
await until(async () => (await all()).count === '31 rules · 28 on');
a = await all();
check('a second u brings the first back too: every rule is as it was before the two removals, in its place, and the cursor is still on its rule',
  a.at === 'Wind holds' && JSON.stringify(model.rules.map((r) => [r.id, r.on])) === before && JSON.stringify(rules(a).slice(13, 16).map((r) => r.split(' | ')[0])) === JSON.stringify(['Crane telemetry', 'Hoist counters', 'Wind holds']), [a.at, a.said, rules(a).slice(13, 16)]);
// A rule that folds in the thread behind: the thread follows.
await page.key('/');
await page.type('review');
await page.key('Enter');
await page.key('D');
await until(async () => (await chip()) === '5 folded');
check('removing a rule that folds in the thread behind shows its messages whole there: the count is 5 folded', sent('remove-fold-rule').at(-1)?.rule_id === REVIEW && (await chip()) === '5 folded', await chip());
await keyActs('.fa-head .fm-said-undo');
await page.key('u');
await until(async () => (await chip()) === '15 folded');
a = await all();
check('u brings it back while the field still holds "review": the rule is listed again, the cursor on it', a.at === 'Review updates' && (await chip()) === '15 folded', [a.at, await chip()]);
await page.key('/');
await page.key('Escape');
await page.key('Escape');

// ---------- Edit, and New rule ----------
await to('Deploy notices');
await page.key('e');
await until(async () => (await dialog())?.count.startsWith('Matches'));
let d = await dialog();
check('e opens the rule\'s dialog on the cursor\'s rule, in the place of all rules: its way out reads "Back to all rules" on its button and in the key line, and it counts over the thread behind',
  d?.title === 'Edit rule' && d.name === 'Deploy notices' && d.leave === 'Back to all rules' && (await all()) === null && (await hints()).includes('Esc Back to all rules') && d.count.startsWith('Matches 2 of 26 messages in this thread.'), [d, await hints()]);
await page.shot('foldall-edit-1440.png');
await page.click('.fd-panel [name="starts"]');
await page.click('.fd-panel [name="starts-words"]');
await page.type('Deployed planner-api 2026.12.14-2');
await until(async () => (await dialog()).count.startsWith('Matches 1 of'));
d = await dialog();
check('once a field differs from the rule as kept, the button and the key line read "Discard changes", and the count follows the change',
  d.leave === 'Discard changes' && (await hints()).includes('Esc Discard changes') && d.count.startsWith('Matches 1 of 26 messages in this thread.'), [d, await hints()]);
await page.shot('foldall-edit-changed-1440.png');
await page.key('Escape');
await opens();
a = await all();
check('Esc there discards them and comes back to all rules, the cursor on that rule: slk kept nothing, and the head says again what it said before the dialog, with its Undo, which no toast took meanwhile',
  a?.at === 'Deploy notices' && !sent('save-fold-rule').length && (await dialog()) === null && a.said === 'Hoist counters is on in #crane-ops | Undou' && (await toast()) === '', [a?.at, a?.said, await toast()]);
await page.key('e');
await until(async () => (await dialog())?.count);
await sleep(450);
await page.key('Enter');
await opens();
a = await all();
check('Enter in the dialog saves the rule and comes back to all rules, the cursor on that rule, and the head says it was saved, with Undo',
  sent('save-fold-rule').at(-1)?.rule.id === idOf('Deploy notices') && a?.at === 'Deploy notices' && a.said === 'Deploy notices saved · 2 folded | Undou' && (await toast()) === '', [sent('save-fold-rule').at(-1)?.rule, a?.at, a?.said]);
await to('Crane telemetry');
await page.click(`${rowOf('Crane telemetry')} .fa-edit`);
await until(async () => (await dialog())?.count.startsWith('This rule'));
d = await dialog();
check('Edit on a rule of another channel: the dialog gives no count and says "This rule is for #crane-ops, so it folds nothing in this thread.", and Where offers its channel and Every channel only',
  d?.name === 'Crane telemetry' && d.count === 'This rule is for #crane-ops, so it folds nothing in this thread.' && d.where === '#crane-ops | Every channel', d);
await page.shot('foldall-edit-other-1440.png');
await page.key('Escape');
await opens();
await page.key('n');
await until(dialog);
d = await dialog();
check('n opens the dialog for a new rule, empty, with the same way back', d?.title === 'New rule' && d.name === '' && d.leave === 'Back to all rules', d);
await page.key('Escape');
await opens();
check('and Esc there comes back to all rules', (await top()) === 'fold-all', await top());
await page.click('.fa-head .fa-new');
await until(dialog);
check('a press on New rule opens it too', (await dialog())?.title === 'New rule', await dialog());
// A new rule saved from there: all rules comes back with the cursor on it.
await page.click('.fd-sender [data-sender="is"]');
await page.type('Tide table');
await page.click('.fd-panel [name="name"]');
await page.type('Tide table');
await until(async () => (await dialog())?.count.startsWith('Matches 0 of 26'));
await sleep(450);
await page.key('Enter');
await opens();
await until(async () => (await all())?.at === 'Tide table');
a = await all();
check('a new rule saved in the dialog: all rules comes back with the rule listed last, after every rule there was, the cursor on it, and the head says it was saved, with Undo',
  sent('save-fold-rule').at(-1)?.rule.name === 'Tide table' && !sent('save-fold-rule').at(-1).rule.id && a?.at === 'Tide table' && names(a).at(-1) === 'Tide table' && a.count === '32 rules · 29 on' && a.said === 'Tide table saved · 0 folded | Undou', [sent('save-fold-rule').at(-1)?.rule, a?.at, a?.count, a?.said]);
await keyActs('.fa-head .fm-said-undo');
await page.key('u');
await until(async () => (await all()).count === '31 rules · 28 on');
a = await all();
check('u takes the new rule back, and the cursor goes to the last rule: no row takes the place of the last one', !rules(a).some((r) => r.startsWith('Tide table |')) && a.at === 'Recount results', [a.count, a.at]);
await page.key('Enter');
await until(async () => (await all())?.said.startsWith('Recount results is off'));
check('Enter then acts on that row, not on the New rule button the press was on', (await top()) === 'fold-all' && sent('set-fold-rule-on').at(-1)?.rule_id === idOf('Recount results'), [await top(), sent('set-fold-rule-on').at(-1)]);
await keyActs('.fa-head .fm-said-undo');
await page.key('u');
await until(async () => (await all()).count === '31 rules · 28 on');
// The same with a press on the head's Undo: it is his Undo as u is.
await page.key('n');
await until(dialog);
await page.click('.fd-sender [data-sender="is"]');
await page.type('Tide table');
await page.click('.fd-panel [name="name"]');
await page.type('Tide table');
await until(async () => (await dialog())?.count.startsWith('Matches 0 of 26'));
await sleep(450);
await page.key('Enter');
await opens();
await until(async () => (await all())?.at === 'Tide table');
await page.click('.fa-head .fm-said-undo');
await until(async () => (await all()).count === '31 rules · 28 on');
a = await all();
got = await js("document.activeElement?.matches('.fa-q') ? 'the find field' : 'the list'");
check('a press on Undo takes the new rule back as u does: the keys are in the list, not in the find field, and the cursor goes to the last rule',
  !rules(a).some((r) => r.startsWith('Tide table |')) && a.at === 'Recount results' && got === 'the list', [a.count, a.at, got]);

// ---------- The keys act on the row under the mouse ----------
await to('Gate opens');
await page.mouse(5, 5);
await page.mouse(...(await mid(`${rowOf('Gate closes')} .fa-name`)));
await until(async () => (await all()).at === 'Gate closes');
const gate = idOf('Gate closes');
await page.key('o');
await until(async () => (await all()).said.startsWith('Gate closes is off'));
got = [sent('set-fold-rule-on').at(-1)];
await page.key('Enter');
await until(async () => (await all()).said.startsWith('Gate closes is on'));
got.push(sent('set-fold-rule-on').at(-1));
await page.key('D');
await until(async () => (await all()).said.startsWith('Gate closes removed'));
got.push(sent('remove-fold-rule').at(-1));
check('with the mouse on a rule of #gate-log, o, Enter and D act on that rule and no other: off, on, removed',
  got[0]?.rule_id === gate && got[0].on === false && got[1]?.rule_id === gate && got[1].on === true && got[2]?.rule_id === gate, got);
for (const back of ['Gate closes is on', 'Gate closes is off']) {
  await keyActs('.fa-head .fm-said-undo');
  await page.key('u');
  await until(async () => (await all()).said.startsWith(back));
}
await keyActs('.fa-head .fm-said-undo');
await page.key('u');
await until(async () => (await all()).said.startsWith('Deploy notices saved'));
await page.mouse(5, 5);

// ---------- A slow slk, and a change slk refuses ----------
// From hold() to release() slk takes no request.
await to('Hoist counters');
got = { removes: sent('remove-fold-rule').length };
hold();
await page.key('D');
await page.key('D');
await sleep(200);
a = await all();
got = { ...got, asked: sent('remove-fold-rule').length - got.removes, count: a.count, said: a.said };
check('D pressed twice before slk answers asks slk once, and the rule is listed until slk answers', got.asked === 1 && got.count === '31 rules · 28 on' && got.said === 'Deploy notices saved · 2 folded | Undou', got);
release();
await until(async () => (await all()).count === '30 rules · 27 on');
await sleep(200);
a = await all();
check('slk\'s one answer is what the head then says, with its Undo: "Hoist counters removed"', a.said === 'Hoist counters removed | Undou' && sent('remove-fold-rule').length === got.removes + 1, [a.said, sent('remove-fold-rule').length - got.removes]);
// A rule slk no longer keeps, which the page has not heard yet (it was
// removed from the command line): slk refuses the change to it.
const wind = idOf('Wind holds');
model.rules.splice(model.rules.findIndex((r) => r.id === wind), 1);
await to('Wind holds');
await page.key('o');
await until(async () => !!(await js("document.querySelector('.fa-head .fm-said-why')")));
a = await all();
line = await hints();
got = await js("document.querySelector('.fa-head .fm-said-undo')?.title");
check('a change slk refuses is said in the head, and the Undo of the change before it stays, named in its title: the key line still offers u Undo',
  a.said.endsWith(' | Undou') && !!(await js("document.querySelector('.fa-head .fm-said .st-bang')")) && line.includes('u Undo') && got === 'Undo: Hoist counters removed', [a.said, line, got]);
// slk names a rule it no longer keeps by its id, which no row shows:
// the head says the rule by the name its row still has.
check('the head says the rule slk no longer keeps by its name, "Wind holds is already gone.", and by no id', a.said === 'Wind holds is already gone. | Undou' && !a.said.includes(wind), [a.said, wind]);
await page.shot('foldall-refused-keeps-undo-1440.png');
await page.size(760, 820);
await sleep(200);
got = await js(`(() => {
  const said = document.querySelector('.fa-head .fm-said'), name = said.querySelector('.fm-said-name'), rest = said.querySelector('.fm-said-rest'), undo = said.querySelector('.fm-said-undo');
  return { name: name?.textContent, rest: rest?.textContent, restWhole: !!rest && rest.scrollWidth <= rest.clientWidth, nameFits: !!name && name.scrollWidth <= name.clientWidth, undo: !!undo && undo.scrollWidth <= undo.clientWidth, title: said.querySelector('.fm-said-words').title };
})()`);
check('at 760 wide that sentence stands whole beside Undo: "is already gone." is not cut, and the name gives way first', got.name === 'Wind holds' && got.rest === ' is already gone.' && got.restWhole && got.nameFits && got.undo && got.title === 'Wind holds is already gone.', got);
await page.shot('foldall-refused-keeps-undo-760.png');
await page.size(1440, 820);
await sleep(200);
await keyActs('.fa-head .fm-said-undo');
await page.key('u');
await until(async () => (await all()).count === '31 rules · 28 on');
check('and u takes the removal back: the rule is listed again', rules(await all()).some((r) => r.startsWith('Hoist counters |')), (await all()).said);
// Two presses on Remove before slk answers.
await to('Gate closes');
got = { removes: sent('remove-fold-rule').length, at: await mid(`${rowOf('Gate closes')} .fa-remove`) };
await page.untilClickActs(got.at);
hold();
await page.mouse(...got.at, true);
await page.mouse(...got.at, true);
await sleep(200);
got.asked = sent('remove-fold-rule').length - got.removes;
release();
await until(async () => (await all()).said.startsWith('Gate closes removed'));
await sleep(200);
a = await all();
check('two presses on Remove before slk answers ask slk once, and the head says the removal with its Undo', got.asked === 1 && sent('remove-fold-rule').length === got.removes + 1 && a.said === 'Gate closes removed | Undou', [got, a.said]);
await keyActs('.fa-head .fm-said-undo');
await page.key('u');
await until(async () => (await all()).count === '31 rules · 28 on');
// slk answers after all rules closed: the page's toast says it.
await to('Gate closes');
hold();
await page.key('D');
await page.key('Escape');
await until(async () => (await top()) === '');
got = [await toast()];
release();
await until(async () => (await toast()).startsWith('Gate closes removed'));
got.push(await toast());
check('an answer that comes after all rules closed is said by the page\'s toast, with its Undo, in the place of the Undo the dialog handed it as it closed', got[0] === 'Deploy notices saved · 2 folded | Undo' && got[1] === 'Gate closes removed | Undo', got);
await keyActs('#fm-toast .fm-undo');
await page.key('u');
await until(() => model.rules.some((r) => r.name === 'Gate closes'));
check('and u on the page takes it back', model.rules.some((r) => r.name === 'Gate closes'), model.rules.length);
await page.asReader('slk.foldall.open()');
await opens();

// ---------- Close ----------
await to('Wind holds');
await page.key('Enter');
await until(async () => (await all()).said.startsWith('Wind holds is on'));
check('Enter on a rule that is off turns it on, as o does', sent('set-fold-rule-on').at(-1)?.on === true && sent('set-fold-rule-on').at(-1).rule_id === idOf('Wind holds'), sent('set-fold-rule-on').at(-1));
await page.key('Escape');
await until(toast);
check('Esc closes all rules, back to the page, and hands the Undo it showed to the page\'s toast', (await all()) === null && (await top()) === '' && (await toast()) === 'Wind holds is on in #crane-ops | Undo', [await top(), await toast()]);
await keyActs('#fm-toast .fm-undo');
// The toast's Undo is the control of one change: after u it names the
// change before, and is another control, still for the still time.
await notes();
const toastUndo = () => js("(() => { const b = document.querySelector('#fm-toast .fm-undo'); return [b.dataset.change || '', slk.identity(b)]; })()");
const undoWas = await toastUndo();
const undos = sent('undo-fold-rule').length;
const toastNext = page.whenTrue("(() => { const t = document.getElementById('fm-toast'); return !t.hidden && t.querySelector('.t b').textContent.startsWith('Deploy notices saved'); })()");
await page.key('u');
const toastNextAt = await toastNext;
await until(async () => model.rules.find((r) => r.name === 'Wind holds').on === false);
check('u on the page takes that change back', model.rules.find((r) => r.name === 'Wind holds').on === false, sent('undo-fold-rule').at(-1));
got = [undoWas, await toastUndo(), await toast()];
check('the toast then says the change before it, and its Undo carries that change\'s number: it is another control than the Undo before',
  got[2] === 'Deploy notices saved · 2 folded | Undo' && got[0][0] !== '' && got[1][0] !== '' && got[0][0] !== got[1][0] && got[0][1] !== got[1][1], got);
await page.key('u', { unseen: true, at: toastNextAt + 100 });
await sleep(200);
got = [sent('undo-fold-rule').length - undos, await notes()];
check('u pressed again 100 ms after the toast changed takes nothing back: one change was undone, and a note says to read the notice first', got[0] === 1 && got[1] === 'The notice just changed. Read it, then press u again.', got);
await page.asReader('slk.foldall.open()');
await opens();
await page.click('.fa-head .fa-close');
check('a press on Close closes it', (await all()) === null && (await top()) === '', await top());

// ---------- Narrow ----------
await page.size(760, 820);
await page.asReader('slk.foldall.open()');
await opens();
got = await js(`(() => {
  const r = document.querySelector('.fa-list .fa-row'), name = r.querySelector('.fa-name').getBoundingClientRect(), says = r.querySelector('.fa-says').getBoundingClientRect();
  const p = document.querySelector('.fa-panel').getBoundingClientRect(), w = r.querySelector('.fa-where'), wb = w?.getBoundingClientRect();
  return { under: says.top >= name.bottom - 1 && Math.abs(says.left - name.left) <= 1, beside: !!w && wb.left >= name.right - 1 && wb.top < name.bottom && wb.bottom > name.top && w.scrollWidth <= w.clientWidth && wb.right <= r.querySelector('.fa-sw').getBoundingClientRect().left, inside: p.left >= 0 && p.right <= innerWidth, cols: document.querySelector('.fa-cols').getClientRects().length };
})()`);
check('at 760 wide what a rule matches stands under its name, where it reaches stands whole beside its name, the headings of the columns are gone, and the dialog is inside the window', got.under && got.beside && got.inside && got.cols === 0, got);
line = await hints();
check('at 760 wide the key line keeps what Enter does and Esc Close', line[0] === '↵ Turn off in #dock-scheduler' && line.at(-1) === 'Esc Close', line);
await page.shot('foldall-list-760.png');
await page.key('Escape');
await page.size(1440, 820);

// ---------- Settings ----------
await page.asReader("slk.settings.open('fold:')");
await until(async () => (await top()) === 'settings');
got = await js(`(() => {
  const el = document.querySelector('.st-panel [data-stop="fold:all"]');
  return { at: document.querySelector('.st-panel [data-stop].at')?.dataset.stop || '', label: el?.querySelector('.st-lab').textContent, says: el?.querySelector('.st-fold-count').textContent, button: el?.querySelector('.st-allrules').textContent, rules: document.querySelectorAll('.st-panel [data-stop^="fold:"]').length };
})()`);
check('Settings has one row for Folded messages: "Rules", how many there are and how many are on, and "All rules…"', got.at === 'fold:all' && got.label === 'Rules' && got.says === '31 rules · 28 on' && got.button === 'All rules…' && got.rules === 1, got);
check('the key line there offers ↵ All rules', (await hints()).includes('↵ All rules'), await hints());
await page.shot('foldall-settings-row-1440.png');
// Enter pressed twice: the second is no press on the rule all rules
// opens on.
got = { turns: sent('set-fold-rule-on').length };
await notes();
const enterAt = (await js('performance.now()')) + 30;
await page.key('Enter', { unseen: true, at: enterAt });
await page.key('Enter', { unseen: true, at: enterAt + 120 });
await opens();
await sleep(200);
got = { ...got, turned: sent('set-fold-rule-on').length, notes: await notes() };
check('Enter on it opens all rules in Settings\' place', (await top()) === 'fold-all' && (await js("!document.querySelector('.st-panel:not(.fa-panel)')?.getClientRects().length")), await top());
check('Enter again 120 ms later changes no rule: a note says to look, then press Enter again', got.turned === got.turns && got.notes === '“All rules” just ran. Look, then press Enter again.', got);
await page.key('Escape');
await until(async () => (await top()) === '');
check('Esc there closes to the page, not back to Settings', (await top()) === '');
await page.asReader("slk.settings.open('fold:')");
await until(async () => (await top()) === 'settings');
await page.click('.st-panel .st-allrules');
await opens();
check('a press on "All rules…" opens it too', (await top()) === 'fold-all', await top());
// A row run with no event tells slk.rowRan no time: that refuses no
// Enter. (The press above told its own time, which is past by then.)
await sleep(500);
await page.asReader("slk.rowRan('A row', undefined)");
got = { turns: sent('set-fold-rule-on').length };
await notes();
await page.key('Enter', { unseen: true, at: (await js('performance.now()')) + 30 });
await sleep(400);
got = { ...got, turned: sent('set-fold-rule-on').length, notes: await notes() };
check('slk.rowRan told no time refuses no Enter: Enter in all rules turns the cursor\'s rule off, and no note says a row just ran', got.turned === got.turns + 1 && got.notes === '', got);
await page.key('Escape');

// ---------- Moving a rule ----------
show('all');
await page.open(s.url);
await until(() => js("!!document.querySelector('#thread article.msg')"));
await sleep(200);
await page.asReader('slk.foldall.open()');
await opens();
const [DEPLOY_N, CHECKS_N, STANDUP_N] = ['Deploy notices', 'Check results', 'Standup reminders'].map(idOf);
let turns = sent('set-fold-rule-on').length;
await to('Deploy notices');
await page.key('J');
await until(async () => names(await all())[2] === 'Deploy notices');
a = await all();
check('J moves the cursor\'s rule one row down: slk is told the rule and the rule it then stands before, in one request; the list shows the new order with the cursor still on the moved rule, the head says "Deploy notices moved" with Undo, and no rule is turned',
  same(moves(), [[DEPLOY_N, STANDUP_N]]) && same(names(a).slice(0, 4), ['Review updates', 'Check results', 'Deploy notices', 'Standup reminders']) && a.at === 'Deploy notices' && a.said === 'Deploy notices moved | Undou'
  && a.count === '31 rules · 28 on' && sent('set-fold-rule-on').length === turns, [moves(), names(a).slice(0, 4), a.at, a.said]);
line = await hints();
check('the key line then offers u Undo after what Enter does, and still K J Move rule', line[1] === 'u Undo' && line.includes('KJ Move rule'), line);
await page.key('K');
await until(async () => names(await all())[1] === 'Deploy notices');
check('K moves it one row up again: slk is told the rule it then stands before', same(moves().at(-1), [DEPLOY_N, CHECKS_N]) && (await all()).at === 'Deploy notices', moves());
await page.key('ArrowDown', { shift: true });
await until(async () => names(await all())[2] === 'Deploy notices');
await page.key('ArrowUp', { shift: true });
await until(async () => names(await all())[1] === 'Deploy notices');
check('Shift with the down and the up arrow moves the rule as J and K do', moves().length === 4 && same(names(await all()).slice(0, 3), ['Review updates', 'Deploy notices', 'Check results']) && (await top()) === 'fold-all', [moves(), await top()]);
await page.key('k');
await page.key('K');
await sleep(200);
check('K on the first rule moves nothing and sends nothing', moves().length === 4 && (await all()).at === 'Review updates' && names(await all())[0] === 'Review updates', [moves(), (await all()).at]);
// While the field's words find some of the rules.
await page.key('/');
await page.type('crane');
await page.key('Enter');
await to('Brake test results');
got = moves().length;
await page.key('K');
await until(async () => names(await all())[2] === 'Brake test results');
a = await all();
check('with "crane" in the field, K on the fourth rule found puts it before the third: slk is told that rule, the list still shows the four found, and the cursor is on the moved rule',
  same(moves().slice(got), [[idOf('Brake test results'), idOf('Wind holds')]]) && same(names(a), ['Crane telemetry', 'Hoist counters', 'Brake test results', 'Wind holds']) && a.count === '4 of 31' && a.at === 'Brake test results', [moves().slice(got), names(a), a.count, a.at]);
await page.key('J');
await until(async () => names(await all())[3] === 'Brake test results');
check('J then puts it after the rule it passed and before the rule that follows that one among all the rules: it passes the row he sees it pass and no rule more', same(moves().at(-1), [idOf('Brake test results'), idOf('Customs holds')]), moves().slice(got));
await page.key('J');
await sleep(200);
check('J on the last rule found moves nothing and sends nothing', moves().length === got + 2, moves().slice(got));
await page.key('/');
await page.key('Escape');
await page.key('Escape');
a = await all();
check('with the field cleared the rule stands where he put it among all the rules, right after the rule it passed, and the cursor is on it',
  same(names(a).slice(13, 18), ['Crane telemetry', 'Hoist counters', 'Wind holds', 'Brake test results', 'Customs holds']) && a.at === 'Brake test results' && rules(a).length === 31, [names(a).slice(13, 18), a.at]);
await keyActs('.fa-head .fm-said-undo');
await page.key('u');
await until(async () => names(await all())[15] === 'Brake test results');
a = await all();
check('u takes the last move back: the rule stands where it stood before it, the cursor still on it, and the head offers the move before that with Undo',
  same(names(a).slice(13, 17), ['Crane telemetry', 'Hoist counters', 'Brake test results', 'Wind holds']) && a.at === 'Brake test results' && a.said === 'Brake test results moved | Undou', [names(a).slice(13, 17), a.at, a.said]);
// A change that is not his, after the Undo of a move: the ring is for
// the row an Undo brought back, and that Undo has shown already.
model.rules.find((r) => r.name === 'Hoist counters').on = false;
s.push('fold-rules', { by: '' });
await until(async () => rules(await all())[14].endsWith('| Off'));
got = [rules(await all())[14], await ringed()];
check('after the Undo of a move a rule another slk turned off is not ringed as if the Undo had brought it back', got[0].endsWith('| Off') && got[1] === '', got);
model.rules.find((r) => r.name === 'Hoist counters').on = true;
s.push('fold-rules', { by: '' });
await until(async () => rules(await all())[14].endsWith('| On'));
// A slow slk: a second J on the same rule while the first is unanswered.
got = moves().length;
hold();
await page.key('J');
await page.key('J');
await sleep(200);
check('J asks slk, and the row moves when slk answers: until then the order stands, and a second J on the same rule asks nothing more', moves().length === got + 1 && names(await all())[15] === 'Brake test results', [moves().slice(got), names(await all()).slice(13, 17)]);
release();
await until(async () => names(await all())[16] === 'Brake test results');
// The order after the dialog opens again, and after the page loads again.
const mine = names(await all());
await page.key('Escape');
await until(async () => (await top()) === '');
await page.asReader('slk.foldall.open()');
await opens();
got = [same(names(await all()), mine)];
await page.open(s.url);
await until(() => js("!!document.querySelector('#thread article.msg')"));
await sleep(200);
await page.asReader('slk.foldall.open()');
await opens();
got.push(same(names(await all()), mine), names(await all())[16]);
check('the order he gave is the order all rules has when it opens again, and when the page loads again', same(got, [true, true, 'Brake test results']), [got, mine.slice(13, 18)]);
// Two moves slk refuses: the rule is gone from slk's rules since the
// list was drawn, and the rule to put it before is.
const keptRules = model.rules.slice();
model.rules = model.rules.filter((r) => r.id !== REVIEW);
got = moves().length;
await page.key('J');
await until(async () => !!(await js("document.querySelector('.fa-head .fm-said-why')")));
a = await all();
check('a move of a rule slk no longer keeps is refused: the head says the rule by its name, "Review updates is already gone.", and no row moved', moves().length === got + 1 && a.said.startsWith('Review updates is already gone.') && same(names(a), mine), [moves().slice(got), a.said]);
model.rules = keptRules.filter((r) => r.name !== 'Welcome notes');
await to('Calendar digests');
got = moves().length;
await page.key('J');
await until(async () => (await all()).said.startsWith('The rule to put'));
a = await all();
check('a move before a rule slk no longer keeps is refused: the head says "The rule to put it before is gone, so nothing was moved.", and no row moved',
  same(moves().slice(got), [[idOf('Calendar digests'), '61070707']]) && a.said.startsWith('The rule to put it before is gone, so nothing was moved.') && same(names(a), mine), [moves().slice(got), a.said]);
model.rules = keptRules;

// A drag of a row.
show('all');
await page.open(s.url);
await until(() => js("!!document.querySelector('#thread article.msg')"));
await sleep(200);
await page.asReader('slk.foldall.open()');
await opens();
turns = sent('set-fold-rule-on').length;
const removes = sent('remove-fold-rule').length;
got = moves().length;
let [cb, sb] = [await box(rowOf('Check results')), await box(rowOf('Standup reminders'))];
let grip = await mid(`${rowOf('Review updates')} .fa-name`);
let midDrag = await drag(grip, [grip[0] + 30, Math.round((cb[3] + sb[1]) / 2)], { during: async () => { await page.shot('foldall-mid-drag-1440.png'); return held(); } });
check('a row held by its words and moved is lifted: it stays in its place, a chip with the rule\'s name is up, a line shows between the two rows the drop would go between, the pointer is a closed hand, no row offers its buttons, and the key line names Esc Cancel alone',
  midDrag.lifted === REVIEW && midDrag.chip === 'Review updates' && !!midDrag.line && midDrag.line[1] >= cb[3] - 3 && midDrag.line[3] <= sb[1] + 3 && midDrag.cursor === 'grabbing' && midDrag.buttons === 0 && midDrag.keys === 'Esc Cancel', { midDrag, cb, sb });
await until(async () => names(await all())[2] === 'Review updates');
a = await all();
check('the release drops it there: one move is sent, naming the rule and the rule it then stands before; the list shows the new order, the head says "Review updates moved" with Undo, and the release turned no rule, removed none and opened no dialog',
  same(moves().slice(got), [[REVIEW, STANDUP_N]]) && same(names(a).slice(0, 4), ['Deploy notices', 'Check results', 'Review updates', 'Standup reminders']) && a.said === 'Review updates moved | Undou'
  && sent('set-fold-rule-on').length === turns && sent('remove-fold-rule').length === removes && (await dialog()) === null, [moves().slice(got), names(a).slice(0, 4), a.said]);
await page.shot('foldall-after-drop-1440.png');
got = await held();
check('after the drop nothing of the drag is left: no row lifted, no line, no chip', !got.lifted && !got.line && !got.chip && got.cursor !== 'grabbing', got);
// A slot beside the row held changes nothing.
got = moves().length;
grip = await mid(`${rowOf('Deploy notices')} .fa-name`);
cb = await box(rowOf('Check results'));
midDrag = await drag(grip, [grip[0] + 30, cb[1] + 6], { during: held });
check('a row held over the slot it stands beside shows no line, and its release there sends nothing and turns no rule: the pointer says there is nowhere to go',
  midDrag.lifted === DEPLOY_N && !midDrag.line && midDrag.cursor === 'no-drop' && moves().length === got && sent('set-fold-rule-on').length === turns, [midDrag, moves().slice(got)]);
// Esc ends a drag.
grip = await mid(`${rowOf('Deploy notices')} .fa-name`);
sb = await box(rowOf('Standup reminders'));
midDrag = await drag(grip, [grip[0] + 30, sb[3] - 4], { during: held, release: false });
await page.key('Escape', { unseen: true });
await sleep(120);
const afterEsc = await held();
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: grip[0] + 30, y: sb[3] - 4, button: 'left', buttons: 0, clickCount: 1 });
await page.ended();
await sleep(150);
check('Esc while a row is held ends the drag and leaves all rules open: nothing is sent at Esc or at the release after it, and no rule is turned',
  !!midDrag.line && !afterEsc.lifted && !afterEsc.line && !afterEsc.chip && (await top()) === 'fold-all' && moves().length === got && sent('set-fold-rule-on').length === turns, [midDrag, afterEsc, await top(), moves().slice(got)]);
// A press on a row's switch is the switch's: it holds no row.
grip = await mid(`${rowOf('Deploy notices')} .fa-sw button:last-child`);
midDrag = await drag(grip, [grip[0], grip[1] + 40], { during: held, release: false });
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: grip[0], y: grip[1] + 40, button: 'left', buttons: 0, clickCount: 1 });
await page.ended();
await sleep(150);
check('a press on a row\'s On that moves holds no row and moves no rule', !midDrag.lifted && !midDrag.chip && moves().length === got, midDrag);
await page.key('Escape');
await until(async () => (await top()) === '');

// ---------- A long name in the head's line, at 760 ----------
await page.size(760, 820);
await load('long');
await page.asReader('slk.foldall.open()');
await opens();
const LONG = 'Generator fuel level reports from the north yard';
const headWas = [await box('.fa-new'), await box('.fa-close'), await box('.fa-head')];
got = await js(`[...document.querySelectorAll('.fa-list .fa-name')].map((e) => [e.textContent, e.title, e.scrollWidth <= e.clientWidth])`);
check('at 760 wide every name is written whole or cut to its room, a start of the name with the ellipsis right after a letter', got.length === 4 && got.every(([text, whole, fits]) => fits && cutRight(text, whole)), got);
await page.key('j');
check('j puts the cursor on the rule for every channel, the one with the long name', (await js(`document.querySelector('.fa-list .fa-row.at .fa-name').title`)) === LONG, (await all()).at);
await page.key('o');
await until(async () => (await all()).said);
got = await js(`(() => {
  const said = document.querySelector('.fa-head .fm-said'), name = said.querySelector('.fm-said-name'), rest = said.querySelector('.fm-said-rest'), undo = said.querySelector('.fm-said-undo');
  const u = undo.getBoundingClientRect(), n = document.querySelector('.fa-new').getBoundingClientRect();
  return { name: name?.textContent, nameFits: !!name && name.scrollWidth <= name.clientWidth, rest: rest?.textContent, restWhole: !!rest && rest.scrollWidth <= rest.clientWidth, undoWhole: undo.scrollWidth <= undo.clientWidth && u.right <= n.left, title: said.querySelector('.fm-said-words').title };
})()`);
check('at 760 wide the head says a change to a rule with a long name in one line: the name is cut with the one ellipsis, right after a letter, what was done and where are whole, Undo is whole, and New rule and Close stand where they stood',
  got.name !== LONG && cutRight(got.name || '', LONG) && got.nameFits && got.rest === ' is off in every channel' && got.restWhole && got.undoWhole && got.title === `${LONG} is off in every channel`
  && JSON.stringify([await box('.fa-new'), await box('.fa-close'), await box('.fa-head')]) === JSON.stringify(headWas), [got, headWas, await box('.fa-head')]);
await page.shot('foldall-long-said-760.png');
await page.key('Escape');
await page.size(1440, 820);

// ---------- A name that holds markup ----------
const MARKUP = '<b>Bold</b><img src=x onerror="window.__ran=1">';
show('all');
rename(REVIEW, MARKUP);
await page.open(s.url);
await until(() => js("!!document.querySelector('#thread article.msg')"));
await sleep(200);
await page.asReader('slk.foldall.open()');
await opens();
await page.key('/');
await page.type('<b>bold');
await page.key('Enter');
await page.key('D');
await until(async () => (await all()).said);
got = await js(`(() => {
  const p = document.querySelector('.fa-panel');
  return { found: p.querySelector('.fa-count').textContent, said: p.querySelector('.fm-said-words').title, made: p.querySelectorAll('.fa-name *, .fm-said b, .fm-said img, .fa-list img').length, ran: window.__ran || 0 };
})()`);
check('a rule\'s name that holds markup is found by its letters and shown as its letters, in its row and in the head\'s line: no element is made of it and nothing of it runs',
  sent('remove-fold-rule').at(-1)?.rule_id === REVIEW && got.said === `${MARKUP} removed` && got.made === 0 && got.ran === 0, got);
await page.key('Escape');
await until(async () => (await top()) === '');

// ---------- No rules ----------
await load('none');
await page.asReader('slk.foldall.open()');
await opens();
a = await all();
line = await hints();
check('with no rule at all it says how to make one, has no field to find one, and the key line is n New rule, Esc Close',
  JSON.stringify(a.lines) === JSON.stringify(['No rules yet. To make one, press New rule, or open More on a message and choose “Fold messages like this…”.']) && a.field === null && line.join(' / ') === 'n New rule / Esc Close', [a, line]);
await page.shot('foldall-none-1440.png');
await page.key('Escape');
await page.asReader("slk.settings.open('fold:')");
await until(async () => (await top()) === 'settings');
check('Settings then says "No rules yet" on its row', (await js("document.querySelector('.st-panel .st-fold-count')?.textContent")) === 'No rules yet');
await page.key('Escape');

// ---------- Enter pressed twice on the dialog's Save ----------
// The dialog saves and all rules comes back with its cursor on the saved
// rule, where Enter turns a rule off: an Enter typed with the one that
// saved, or right after a press on Save, is no press on that rule.
await load('all');
await page.asReader('slk.foldall.open()');
await opens();
await page.key('e');
await until(async () => (await dialog())?.count);
await sleep(450);
got = { saves: sent('save-fold-rule').length, turns: sent('set-fold-rule-on').length };
await notes();
let allBack = page.whenTrue("slk.top()?.name === 'fold-all'");
await page.key('Enter', { unseen: true, at: (await js('performance.now()')) + 30 });
let allBackAt = await allBack;
await page.key('Enter', { unseen: true, at: allBackAt + 30 });
await sleep(300);
got = { back: allBackAt != null, saved: sent('save-fold-rule').length - got.saves, turned: sent('set-fold-rule-on').slice(got.turns).map((p) => [p.rule_id, p.on]), notes: await notes(), top: await top(), at: (await all())?.at };
check('Enter on the dialog\'s Save and Enter again 30 ms after all rules came back save the rule once and turn no rule: a note says to look, then press Enter again',
  got.back && got.saved === 1 && !got.turned.length && got.notes === '“Save rule” just ran. Look, then press Enter again.' && got.top === 'fold-all' && got.at === 'Review updates', got);
await page.key('e');
await until(async () => (await dialog())?.count);
await sleep(450);
got = { saves: sent('save-fold-rule').length, turns: sent('set-fold-rule-on').length };
await notes();
allBack = page.whenTrue("slk.top()?.name === 'fold-all'");
await page.click('.fd-panel .fd-save');
allBackAt = await allBack;
await page.key('Enter', { unseen: true, at: allBackAt + 30 });
await sleep(300);
got = { back: allBackAt != null, saved: sent('save-fold-rule').length - got.saves, turned: sent('set-fold-rule-on').slice(got.turns).map((p) => [p.rule_id, p.on]), notes: await notes(), top: await top() };
check('a press on Save and Enter 30 ms after all rules came back turn no rule either, and the same note says so',
  got.back && got.saved === 1 && !got.turned.length && got.notes === '“Save rule” just ran. Look, then press Enter again.' && got.top === 'fold-all', got);

// ---------- Shift with an arrow, held ----------
got = moves().length;
await page.key('ArrowDown', { shift: true, repeat: 8 });
await until(async () => names(await all())[1] === 'Review updates');
await sleep(500);
check('Shift with the down arrow held down moves the rule one row, as J held does: one move is sent, whatever slk answers meanwhile', moves().length === got + 1 && names(await all())[1] === 'Review updates', [moves().slice(got), names(await all()).slice(0, 4)]);
await page.key('Escape');

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=thread
