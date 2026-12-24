// The Claude Code panel's tool calls (internal/gui/sessiongroups.go,
// session-tools.css, session.js), as T3 Code's timeline draws them: a
// run of calls folds under a row that says two of its kinds and how
// many other actions; the turn's to-do updates are its one tasks row, a
// line of its own that ends the run before it; a
// failed call shows on the row by a triangle and a word; the call that
// runs now is the transcript's last line, and the ask's card stays out
// of every fold; a click on the row or o opens and folds it; a call's
// line opens to its output; what the reader opened stays open as slk
// redraws the panel and new calls come; a press on a row that the
// reader's own opening moved is refused for the still time; and the
// transcript stays at its end while a folded run's count grows. How the
// lines stand from one line of the session's to the next is
// session-stream.mjs's. The sessions are the fake claude's "work
// in steps" (fixture/session/steps*). Shot at 1440. Run on lib.mjs's
// stub and headless Chrome; every name is invented.
//
//   node tools/pagetest/session-groups.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { lookOf, stub, browser, check, done, sleep, fixture } from './lib.mjs';

const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const fx = (st, n) => read('session', st, `${n}.html`);
const OPEN = quiet('thread-state').match(/data-thread="([^"]*)"/)[1];

const state = { name: 'steps' };
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel-box'].map((n) => [n, () => read('merged', 'thread', `${n}.html`)])),
  head: () => quiet('head'),
  thread: () => quiet('thread'),
  box: () => quiet('box'),
  pinned: () => fx(state.name, 'pinned'),
  'thread-state': () => fx(state.name, 'thread-state'),
  session: () => fx(state.name, 'session'),
};
const s = await stub({
  part: (n) => parts[n]?.(),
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
const show = async (name) => {
  state.name = name;
  s.push('head', 'thread', 'box', 'pinned', 'thread-state', 'session');
  return until(() => js(`(document.querySelector('#thread > .msgs')?.dataset.thread ?? '') === ${JSON.stringify(OPEN)} && !!document.querySelector('#session .sp-head .st')`));
};
const seen = (sel) => js(`[...document.querySelectorAll(${JSON.stringify(sel)})].filter((e) => e.getClientRects().length && e.checkVisibility()).map((e) => e.textContent.replace(/\\s+/g, ' ').trim())`);
const talkAt = () => js(`(() => { const t = document.querySelector('#session .sp-scroll'); return { atEnd: t.scrollTop + t.clientHeight >= t.scrollHeight - 4, height: t.scrollHeight }; })()`);
const groups = () => js(`[...document.querySelectorAll('#session details.sp-group')].map((d) => ({ key: d.dataset.fold, open: d.open, words: d.querySelector('.sp-sum').textContent.replace(/\\s+/g, ' ').trim(), calls: d.querySelectorAll('.sp-calls > .sp-call').length }))`);
const shownTexts = (n) => until(() => js(`document.querySelectorAll('#session .sp-scroll .sp-text').length === ${n}`));

if (look !== 't3') {
  await show('steps');
  check('slk: the panel does not show', !(await js("!!document.getElementById('session')?.getClientRects().length")));
  done();
}

await page.asReader(`slk.pinned.view('thread')`);
await page.timedPresses();

// ---------- as calls come, the folded run grows and the panel keeps to its end ----------
await show('steps-early');
await shownTexts(1);
await sleep(150);
const early = { groups: await groups(), at: await talkAt(), running: await seen('#session .sp-scroll > .sp-working') };
await show('steps-running');
await until(async () => (await groups())[0]?.words.startsWith('Read 3 files'));
await sleep(150);
const running = { groups: await groups(), at: await talkAt(), running: await seen('#session .sp-scroll > .sp-working'), todos: await seen('#session .sp-todos'), own: await seen('#session .sp-turnwork > details.sp-call > summary') };
check('while it reads, the reads before the one running fold under "Read 2 files", and the last line says the one running', early.groups.length === 1 && early.groups[0].words === 'Read 2 files' && !early.groups[0].open
  && early.running.length === 1 && early.running[0] === 'Reading internal/cache/cache_test.go', early);
check('as more calls come, the same fold (same key) counts on; the to-do update ends the run: it is the turn\'s tasks row, a line of its own under the fold with no list in view, the edit after it a line of its own; the last line says the command that runs, and the panel stays at its end',
  running.groups.length === 1 && running.groups[0].key === early.groups[0].key && running.groups[0].words === 'Read 3 files and searched 1 time'
  && JSON.stringify(running.own) === JSON.stringify(['Tasks 1/4 · Fix the stale entry', 'Edited internal/cache/cache.go +2 −1'])
  && running.running.length === 1 && running.running[0] === 'Running go test ./internal/cache/' && running.todos.length === 0 && early.at.atEnd && running.at.atEnd, { early, running });
await page.shot('session-groups-1440-running.png');

// ---------- a run the reader opened stays open as calls join it ----------
await show('steps-early');
await until(async () => (await groups())[0]?.words === 'Read 2 files');
await page.click('#session details.sp-group .sp-sum');
await until(async () => (await groups())[0].open);
// The reader's pointer leaves the row: a row whose words change under a resting
// pointer raises the page's hold, as any control does.
await page.mouse(5, 5, false);
const openEarly = await groups();
await show('steps-running');
await until(async () => (await groups())[0]?.words.startsWith('Read 3 files'));
await sleep(150);
const openLater = await groups();
check('a run the reader opened stays open as slk draws it again with more calls in it', openEarly[0].open && openLater[0].key === openEarly[0].key && openLater[0].words === 'Read 3 files and searched 1 time' && openLater[0].open && (await talkAt()).atEnd, { openEarly, openLater });
await page.shot('session-groups-1440-open-running.png');
await page.endHold();
await js(`(() => { for (const d of document.querySelectorAll('#session details[data-fold]:not(.sp-turnfold)')) d.open = false; return true; })()`);

// ---------- the ask: its card in the dock, its call out of the fold ----------
await show('steps-asks');
await until(() => js("!!document.querySelector('#session .sp-cardslot .sp-ask')"));
await sleep(150);
const asks = await js(`(() => {
  const p = document.getElementById('session');
  const card = p.querySelector('.sp-cardslot .sp-ask');
  const push = [...p.querySelectorAll('.sp-tool')].find((t) => t.textContent.includes('git push'));
  return { card: card ? card.textContent.replace(/\\s+/g, ' ').trim() : '', cardShown: !!card?.getClientRects().length, inFold: !!push?.closest('details'), push: push ? push.textContent.replace(/\\s+/g, ' ').trim() : '', pushShown: !!push?.getClientRects().length, asksInFolds: p.querySelectorAll('details .sp-ask, details [data-action="answer-session"]').length };
})()`);
check('an ask: its card shows in the dock, never in a fold, and the call it asks about is the last line, "Wants to run" and the command', asks.cardShown && asks.card.includes('May it run Bash git push origin fix-cache') && !asks.inFold && asks.pushShown && asks.push === 'Wants to run git push origin fix-cache' && asks.asksInFolds === 0, asks);

// ---------- the ended turn: folded runs, a failure through its fold ----------
await show('steps');
await shownTexts(3);
// The turn ended: its work folds under its line (session-stream.mjs
// holds that), and a click on the line opens it for what follows.
const TURN = '#session details.sp-turnfold';
const turnFolded = await until(() => js(`document.querySelector('${TURN}')?.open === false`), 1500);
await page.click(`${TURN} > summary`);
const turnOpened = await until(() => js(`document.querySelector('${TURN}').open`), 1500);
check('the ended turn\'s work is folded under its line, and a click on the line opens it', turnFolded && turnOpened, { turnFolded, turnOpened });
await sleep(150);
const ended = await groups();
const failure = await js(`(() => { const f = document.querySelector('#session details.sp-group .sp-sum .sp-failed'); return f && f.getClientRects().length ? { text: f.textContent.trim(), shape: !!f.querySelector('svg path') } : null; })()`);
const titles = await js(`[...document.querySelectorAll('#session details.sp-group .sp-sumw')].map((e) => e.title)`);
check('the ended turn folds each run under two of its kinds and its other actions, what changes something before what reads, and the row\'s title counts every kind; no row counts a to-do update', ended.length === 2 && ended.every((g) => !g.open)
  && ended[0].words === 'Read 3 files and searched 1 time' && ended[0].calls === 4 && titles[0] === 'Read 3 files, searched 1 time'
  && /^Edited 1 file, ran 2 commands and performed 1 other action ?1 failed$/.test(ended[1].words) && ended[1].calls === 4 && titles[1] === 'Edited 1 file, ran 2 commands, used 1 other tool', { ended, titles });
check('a failed call shows on its folded row: a triangle and "1 failed"', failure?.text === '1 failed' && failure.shape, failure);
const tasks = await seen('#session .sp-turnwork > details.sp-call > summary');
check('the turn\'s tasks row is a line of its own between the two runs, "Tasks 4/4" as the last update left it, and no list shows until it is opened; the push he allowed is a line of its own too',
  JSON.stringify(tasks) === JSON.stringify(['Tasks 4/4', 'Ran git push origin fix-cache']) && (await seen('#session .sp-todos')).length === 0
  && (await js(`document.querySelectorAll('#session .sp-scroll .sp-todos').length`)) === 1, tasks);
await js(`(() => { const t = document.querySelector('#session .sp-scroll'); t.scrollTop = 0; return true; })()`);
await sleep(150);
await page.shot('session-groups-1440-folded.png');

// ---------- a click opens a fold; it stays open as slk redraws ----------
await page.click('#session details.sp-group .sp-sum');
await until(async () => (await groups())[0].open);
const opened = await js(`(() => { const d = document.querySelector('#session details.sp-group'); return { open: d.open, lines: [...d.querySelectorAll('.sp-calls > .sp-call > summary')].filter((e) => e.getClientRects().length).map((e) => Math.round(e.getBoundingClientRect().height)), shut: [...d.querySelectorAll('.sp-calls > .sp-call')].every((c) => !c.open) }; })()`);
check('a click on the row opens it: its 4 calls show, each one line, each shut', opened.open && opened.lines.length === 4 && opened.lines.every((h) => h === 20) && opened.shut, opened);
// The second run, which the opening of the first moved.
await page.click('#session details.sp-group[data-fold="g7"] > .sp-sum');
await until(async () => (await groups())[1].open);
const TEST = '#session details.sp-group details.sp-call[data-fold="c8"]';
await sleep(450);
await page.click(`${TEST} > summary`);
await until(() => js(`document.querySelector('${TEST}').open`));
const out = await js(`document.querySelector('${TEST} .sp-outtext')?.textContent || ''`);
check('a click on a command\'s line opens its output under it, as text', out.includes('--- PASS: TestHit_1') && out.includes('ok  \texample.com/project/internal/cache\t0.412s'), out);
await page.shot('session-groups-1440-open.png');
const k0 = (await groups())[0].key;
s.push('session');
await sleep(300);
state.name = 'steps';
s.push('pinned', 'thread-state', 'session');
await sleep(300);
const after = { groups: await groups(), out: await js(`!!document.querySelector('${TEST}')?.open`) };
check('what the reader opened stays open as slk draws the panel again', after.groups[0].key === k0 && after.groups[0].open && after.groups[1].open && after.out, after);

// ---------- o opens and folds the newest fold in view ----------
await page.asReader('(slk.session.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)');
await page.key('l');
await until(() => js('slk.session.active()'), 1000);
await js(`(() => { const t = document.querySelector('#session .sp-scroll'); t.scrollTop = t.scrollHeight; return true; })()`);
await sleep(150);
const lastFold = () => js(`(() => { const t = document.querySelector('#session .sp-scroll').getBoundingClientRect(); const rows = [...document.querySelectorAll('#session details[data-fold] > summary')].filter((e) => { const r = e.getBoundingClientRect(); return r.height && r.top >= t.top && r.bottom <= t.bottom; }); const d = rows.at(-1)?.parentElement; return d ? [d.dataset.fold, d.open] : null; })()`);
const before = await lastFold();
await page.key('o');
await sleep(100);
const once = await js(`document.querySelector('#session details[data-fold="${before?.[0]}"]')?.open`);
await page.key('o');
await sleep(100);
const twice = await js(`document.querySelector('#session details[data-fold="${before?.[0]}"]')?.open`);
check('o, with the keys in the panel, opens the newest fold in view, and o again folds it', !!before && once === !before[1] && twice === before[1], { before, once, twice });
const hint = await js(`[...document.querySelectorAll('#hints > *')].map((h) => h.textContent.replace(/\\s+/g, ' ').trim())`);
await page.key('Escape');

// ---------- the reader's own opening moves the rows below: a press there waits ----------
await show('steps');
await js(`(() => { for (const d of document.querySelectorAll('#session details[data-fold]:not(.sp-turnfold)')) d.open = false; const t = document.querySelector('#session .sp-scroll'); t.scrollTop = 0; return true; })()`);
await sleep(600);
await js(`(() => { window.__gToasts = []; const own = slk.toast; slk.toast = function (t, k) { window.__gToasts.push(String(t)); return own.call(this, t, k); }; return true; })()`);
const firstOpens = page.whenTrue("!!document.querySelector('#session details.sp-group')?.open");
await page.click('#session details.sp-group .sp-sum');
const openedAt = await firstOpens;
const second = await js(`(() => { const s = document.querySelectorAll('#session details.sp-group > .sp-sum')[1]; s.scrollIntoView({ block: 'nearest' }); const r = s.getBoundingClientRect(); return { x: r.left + 20, y: r.top + r.height / 2, waits: slk.clickWaits(r.left + 20, r.top + r.height / 2) }; })()`);
page.refusedPress('a press on the second fold\'s row, which the reader\'s opening of the first just moved', { at: openedAt == null ? null : openedAt + 150 });
await page.mouse(second.x, second.y, true);
await until(() => js('window.__gToasts.length > 0'), 500);
const moved = { waits: second.waits, toasts: await js('window.__gToasts.slice()'), open: (await groups())[1].open };
check('a press on a row the reader\'s own opening of a fold just moved is refused, and the row stays folded', moved.waits > 0 && !moved.open && moved.toasts.includes('The page moved. Click again.'), moved);
await page.endHold();

// ---------- o turns what is in view, never a line under a shut row ----------
// The turn waits on its ask: the newest fold in view is its second run's row.
await show('steps-asks');
await page.endHold(); // slk drew another state under the reader's keys
await js(`(() => { for (const d of document.querySelectorAll('#session details[data-fold]:not(.sp-turnfold)')) d.open = false; const t = document.querySelector('#session .sp-scroll'); t.scrollTop = t.scrollHeight; return true; })()`);
await page.asReader('(slk.session.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)');
await page.key('l');
await until(() => js('slk.session.active()'), 1000);
await sleep(450);
const under = () => js(`[...document.querySelectorAll('#session details.sp-group details.sp-call')].filter((c) => c.open).map((c) => c.dataset.fold)`);
await page.key('o');
await sleep(150);
const viaO = { row: (await groups())[1].open, under: await under() };
await page.key('o');
await sleep(150);
const viaO2 = { row: (await groups())[1].open, under: await under() };
check('with the run\'s row shut and its calls under it, o opens the row, the one fold in view, and no line hidden under it; with the row open, o turns the newest line that opens under it',
  viaO.row && viaO.under.length === 0 && viaO2.row && viaO2.under.join() === 'c9', { viaO, viaO2 });
await page.key('Escape');

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
