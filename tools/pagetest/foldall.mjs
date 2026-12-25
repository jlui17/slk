// All rules (foldall.js): one dialog that lists every rule of Folded
// messages, in groups by where each reaches, and turns one off and on,
// edits, removes and makes one. Settings has one row that opens it. The
// rules are the 31 slk draws for the lists' story (internal/gui,
// TestFoldListFixtures); foldlists/story.mjs is the stub's slk. Run on
// lib.mjs's stub and headless Chrome; every person and message is
// invented.
//
//   node tools/pagetest/foldall.mjs   (tools/page-test.sh runs every check)
import { browser, check, done, sleep } from './lib.mjs';
import { story, REVIEW, HARBOR } from './foldlists/story.mjs';

const { s, model, show, sent, hold, release, rename } = await story('all');
const page = await browser({ width: 1440, height: 820 });
const { js } = page;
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
// heading ('== …') and each rule (its name, what it matches, Off or On);
// at is the rule the cursor is on, and buttons what that row shows.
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
    lines: [...p.querySelector('.fa-list').children].map((e) => (e.matches('.fa-grp') ? '== ' + [...e.children].map((c) => c.textContent).join(' ') : e.matches('.fa-none') ? e.textContent
      : [e.querySelector('.fa-name').textContent, e.querySelector('.fa-says').textContent, e.querySelector('.fa-sw [aria-pressed="true"]').textContent].join(' | '))),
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
const rules = (a) => a.lines.filter((x) => !x.startsWith('== '));
const groups = (a) => a.lines.filter((x) => x.startsWith('== ')).map((x) => x.slice(3));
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
await page.mouse(...(await mid(`${rowOf('Out of office replies')} .fa-name`)));
await sleep(200);
a = await all();
line = await hints();
check('the pointer comes to rest on the third row with the cursor on the first: one row is lit and has Edit and Remove, the cursor\'s, and the key line speaks for it',
  a.at === 'Calendar digests' && a.lit === 1 && a.shows === 1 && a.buttons === 'Edit | Remove' && line[0] === '↵ Turn off in every channel', [a.at, a.lit, a.shows, a.buttons, line]);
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
check('the rules stand in groups by where they reach: every channel first, then each channel by its name, then each thread, named by its channel and its title, or the day it started where slk has no title',
  JSON.stringify(groups(a).slice(0, 11)) === JSON.stringify(['Every channel', '#crane-ops', '#customs', '#deploys', '#dock-scheduler', '#gate-log', '#reefer-ops', '#tides', '#yard-ops',
    'Thread #crane-ops › Crane 4: hoist brake', 'Thread #deploys › Planner database: nightly backups'])
  && groups(a)[11] === 'Thread #dock-scheduler › Berth planner: move slot conflict checks to the server' && /^Thread #yard-ops › started \w+ \d+, 2025$/.test(groups(a)[12]) && groups(a).length === 13, groups(a));
check('a row is the rule\'s name, what it matches in a few words, and Off or On; a group\'s rules are by name',
  JSON.stringify(rules(a).slice(0, 5)) === JSON.stringify(['Calendar digests | sender is “Calendar” · from an app | On', 'Deploy notices | sender is “Deploy notices” · from an app | On',
    'Out of office replies | text starts with “I am out of the office” | On', 'Standup reminders | sender is “Standup bot” · from an app | Off', 'Welcome notes | sender is “Welcome bot” · from an app | On']) && rules(a).length === 31, rules(a).slice(0, 5));
check('two rules of one sender differ early, in what is not cut',
  rules(a).includes('Customs holds | sender is “Customs feed” · text starts with “Holds today” · from an app | On') && rules(a).includes('Customs releases | sender is “Customs feed” · text starts with “Released” · from an app | On'), rules(a).filter((r) => r.startsWith('Customs')));
check('the cursor is on the first rule, the one lit row, which shows Edit and Remove', a.at === 'Calendar digests' && a.lit === 1 && a.buttons === 'Edit | Remove', a);
got = { ...(await marked('.fa-list .fa-row.at')), want: await fillOf(), part: await keysPart() };
check('the cursor\'s row has the page\'s own mark, the bar at its left over the fill, and the key line names the dialog by its title, whole: "All rules"', got.bar && got.fill === got.want && got.part.text === 'All rules' && got.part.whole, got);
line = await hints();
check('the key line: ↵ Turn off in every channel, e Edit, D Remove, n New rule, / Find, j k Move, Esc Close', line.join(' / ') === '↵ Turn off in every channel / e Edit / D Remove / n New rule / / Find / jk Move / Esc Close', line);
got = await js(`(() => {
  const r = document.querySelector('.fa-list .fa-row');
  return { name: r.querySelector('.fa-name').title, says: r.querySelector('.fa-says').title, panel: Math.round(document.querySelector('.fa-panel').getBoundingClientRect().width) };
})()`);
check('a name\'s title is the whole name, what it matches has slk\'s whole sentence for a title, and the dialog is 960 wide',
  got.name === 'Calendar digests' && got.says === 'The sender\'s name is exactly “Calendar” and it is from an app, in every channel.' && got.panel === 960, got);
await page.shot('foldall-list-1440.png');

await page.mouse(5, 5);
await page.mouse(...(await mid(`${rowOf('Out of office replies')} .fa-name`)));
await until(async () => (await all()).at === 'Out of office replies');
a = await all();
check('the mouse on the third row takes the cursor there: one row is lit, and it shows Edit and Remove', a.at === 'Out of office replies' && a.lit === 1 && a.buttons === 'Edit | Remove', a);
await page.shot('foldall-hover-1440.png');
await page.key('k');
check('with the mouse at rest there, k still moves the cursor', (await all()).at === 'Deploy notices', (await all()).at);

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
check('"deploy" finds rules by name, by sender and by channel: 6 of 31, in their groups, and the key line is ↵ To the list, Esc Clear',
  a.count === '6 of 31' && JSON.stringify(rules(a).map((r) => r.split(' | ')[0])) === JSON.stringify(['Deploy notices', 'Build finished', 'Canary reports', 'Rollback alerts', 'Staging deploys', 'Backup finished'])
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
  a.at === 'Wind holds' && a.said === 'Crane telemetry removed | Undou' && JSON.stringify(rules(a).slice(5, 7).map((r) => r.split(' | ')[0])) === JSON.stringify(['Hoist counters', 'Wind holds']), [a.at, a.said, rules(a).slice(5, 8)]);
await page.shot('foldall-removed-undo-1440.png');
await keyActs('.fa-head .fm-said-undo');
await page.key('u');
await until(async () => (await all()).count === '31 rules · 28 on');
a = await all();
check('a second u brings the first back too: every rule is as it was before the two removals, in its place, and the cursor is still on its rule',
  a.at === 'Wind holds' && JSON.stringify(model.rules.map((r) => [r.id, r.on])) === before && JSON.stringify(rules(a).slice(5, 8).map((r) => r.split(' | ')[0])) === JSON.stringify(['Crane telemetry', 'Hoist counters', 'Wind holds']), [a.at, a.said, rules(a).slice(5, 8)]);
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
check('a new rule saved in the dialog: all rules comes back with the rule listed in its channel\'s group, the cursor on it, and the head says it was saved, with Undo',
  sent('save-fold-rule').at(-1)?.rule.name === 'Tide table' && !sent('save-fold-rule').at(-1).rule.id && a?.at === 'Tide table' && a.count === '32 rules · 29 on' && a.said === 'Tide table saved · 0 folded | Undou', [sent('save-fold-rule').at(-1)?.rule, a?.at, a?.count, a?.said]);
await keyActs('.fa-head .fm-said-undo');
await page.key('u');
await until(async () => (await all()).count === '31 rules · 28 on');
a = await all();
check('u takes the new rule back, and the cursor goes to the rule that takes its row\'s place', !rules(a).some((r) => r.startsWith('Tide table |')) && a.at === 'Gate closes', [a.count, a.at]);
await page.key('Enter');
await until(async () => (await all())?.said.startsWith('Gate closes is off'));
check('Enter then acts on that row, not on the New rule button the press was on', (await top()) === 'fold-all' && sent('set-fold-rule-on').at(-1)?.rule_id === idOf('Gate closes'), [await top(), sent('set-fold-rule-on').at(-1)]);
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
check('a press on Undo takes the new rule back as u does: the keys are in the list, not in the find field, and the cursor goes to the rule that takes its row\'s place',
  !rules(a).some((r) => r.startsWith('Tide table |')) && a.at === 'Gate closes' && got === 'the list', [a.count, a.at, got]);

// ---------- The keys act on the row under the mouse ----------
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
  const p = document.querySelector('.fa-panel').getBoundingClientRect();
  return { under: says.top >= name.bottom - 1 && Math.abs(says.left - name.left) <= 1, inside: p.left >= 0 && p.right <= innerWidth, cols: document.querySelector('.fa-cols').getClientRects().length };
})()`);
check('at 760 wide what a rule matches stands under its name, the headings of the columns are gone, and the dialog is inside the window', got.under && got.inside && got.cols === 0, got);
line = await hints();
check('at 760 wide the key line keeps what Enter does and Esc Close', line[0] === '↵ Turn off in every channel' && line.at(-1) === 'Esc Close', line);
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

// ---------- A long name in the head's line, at 760 ----------
await page.size(760, 820);
await load('long');
await page.asReader('slk.foldall.open()');
await opens();
const LONG = 'Generator fuel level reports from the north yard';
const headWas = [await box('.fa-new'), await box('.fa-close'), await box('.fa-head')];
got = await js(`[...document.querySelectorAll('.fa-list .fa-name')].map((e) => [e.textContent, e.title, e.scrollWidth <= e.clientWidth])`);
check('at 760 wide every name is written whole or cut to its room, a start of the name with the ellipsis right after a letter', got.length === 4 && got.every(([text, whole, fits]) => fits && cutRight(text, whole)), got);
check('all rules opens on the rule for every channel, the one with the long name', (await js(`document.querySelector('.fa-list .fa-row.at .fa-name').title`)) === LONG, (await all()).at);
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

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
