// The Claude Code panel's tool calls (internal/gui/sessiongroups.go,
// session-tools.css, session.js), as T3 Code's timeline draws them: a
// run of calls folds under a row that counts them by kind; a failed call
// shows on the row by a triangle and a word; the call that runs now and
// the ask's card stay out of every fold; a click on the row or o opens
// and folds it; what the reader opened stays open as slk redraws the
// panel and new calls come; a press on a row that the reader's own opening moved is
// refused for the still time; and the transcript stays at its end while
// a folded run's count grows. The sessions are the fake claude's "work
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
const seen = (sel) => js(`[...document.querySelectorAll(${JSON.stringify(sel)})].filter((e) => e.getClientRects().length).map((e) => e.textContent.replace(/\\s+/g, ' ').trim())`);
const talkAt = () => js(`(() => { const t = document.querySelector('#session .sp-scroll'); return { atEnd: t.scrollTop + t.clientHeight >= t.scrollHeight - 4, height: t.scrollHeight }; })()`);
const groups = () => js(`[...document.querySelectorAll('#session details.sp-group')].map((d) => ({ key: d.dataset.fold, open: d.open, words: d.querySelector('.sp-sum').textContent.replace(/\\s+/g, ' ').trim(), calls: d.querySelectorAll('.sp-calls > .sp-tool').length }))`);
const shownTexts = (n) => until(() => js(`document.querySelectorAll('#session .sp-scroll .sp-text').length === ${n}`));

if (look !== 't3') {
  await show('steps');
  check('slk: the panel does not show', !(await js("!!document.getElementById('session')?.getClientRects().length")));
  done();
}

await page.asReader(`slk.pinned.view('thread')`);

// ---------- as calls come, the folded run grows and the panel keeps to its end ----------
await show('steps-early');
await shownTexts(1);
await sleep(150);
const early = { groups: await groups(), at: await talkAt(), running: await seen('#session .sp-scroll > .sp-tool') };
await show('steps-running');
await until(async () => (await groups())[0]?.words.startsWith('Read 3 files'));
await sleep(150);
const running = { groups: await groups(), at: await talkAt(), running: await seen('#session .sp-scroll > .sp-tool'), todos: await seen('#session .sp-todos'), working: await seen('#session .sp-working') };
check('while it reads, the reads before the one running fold under "Read 2 files", and the one running shows below', early.groups.length === 1 && early.groups[0].words === 'Read 2 files' && !early.groups[0].open
  && early.running.length === 1 && early.running[0].includes('Read') && early.running[0].includes('cache_test.go'), early);
check('as more calls come, the same fold (same key) counts them, the running command shows below it with the to-do list, and the panel stays at its end',
  running.groups.length === 1 && running.groups[0].key === early.groups[0].key && running.groups[0].words === 'Read 3 files, searched 1 time'
  && running.running.some((t) => t.includes('go test ./internal/cache/')) && running.todos.length === 1 && running.working.length === 1 && early.at.atEnd && running.at.atEnd, { early, running });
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
check('a run the reader opened stays open as slk draws it again with more calls in it', openEarly[0].open && openLater[0].key === openEarly[0].key && openLater[0].words === 'Read 3 files, searched 1 time' && openLater[0].open && (await talkAt()).atEnd, { openEarly, openLater });
await page.shot('session-groups-1440-open-running.png');
await page.endHold();
await js(`(() => { for (const d of document.querySelectorAll('#session details[data-fold]')) d.open = false; return true; })()`);

// ---------- the ask: its card in the dock, its call out of the fold ----------
await show('steps-asks');
await until(() => js("!!document.querySelector('#session .sp-cardslot .sp-ask')"));
await sleep(150);
const asks = await js(`(() => {
  const p = document.getElementById('session');
  const card = p.querySelector('.sp-cardslot .sp-ask');
  const push = [...p.querySelectorAll('.sp-tool')].find((t) => t.textContent.includes('git push'));
  return { card: card ? card.textContent.replace(/\\s+/g, ' ').trim() : '', cardShown: !!card?.getClientRects().length, inFold: !!push?.closest('details'), pushShown: !!push?.getClientRects().length, asksInFolds: p.querySelectorAll('details .sp-ask, details [data-action="answer-session"]').length };
})()`);
check('an ask: its card shows in the dock, never in a fold, and the call it asks about shows below the folds', asks.cardShown && asks.card.includes('May it run Bash git push origin fix-cache') && !asks.inFold && asks.pushShown && asks.asksInFolds === 0, asks);

// ---------- the ended turn: folded runs, a failure through its fold ----------
await show('steps');
await shownTexts(3);
await sleep(150);
const ended = await groups();
const failure = await js(`(() => { const f = document.querySelector('#session details.sp-group .sp-sum .sp-failed'); return f && f.getClientRects().length ? { text: f.textContent.trim(), shape: !!f.querySelector('svg path') } : null; })()`);
check('the ended turn folds each run under its counts', ended.length === 2 && ended.every((g) => !g.open)
  && ended[0].words.startsWith('Read 3 files, edited 1 file, ran 2 commands, searched 1 time, updated the to-do list, used 1 other tool') && ended[0].calls === 9
  && ended[1].words === 'Ran 1 command, updated the to-do list', ended);
check('a failed call shows on its folded row: a triangle and "1 failed"', failure?.text === '1 failed' && failure.shape, failure);
check('the to-do list is one checklist, at its last update: 4 of 4 done', JSON.stringify(await seen('#session .sp-todoh')) === JSON.stringify(['To-do list 4 of 4 done']), await seen('#session .sp-todoh'));
await js(`(() => { const t = document.querySelector('#session .sp-scroll'); t.scrollTop = 0; return true; })()`);
await sleep(150);
await page.shot('session-groups-1440-folded.png');

// ---------- a click opens a fold; it stays open as slk redraws ----------
await page.click('#session details.sp-group .sp-sum');
await until(async () => (await groups())[0].open);
const opened = await js(`(() => { const d = document.querySelector('#session details.sp-group'); return { open: d.open, lines: [...d.querySelectorAll('.sp-calls > .sp-tool')].filter((e) => e.getClientRects().length).length, outputs: d.querySelectorAll('details.sp-fold').length }; })()`);
check('a click on the row opens it: its 9 calls show, each a line, with the output and changes folds under theirs', opened.open && opened.lines === 9 && opened.outputs >= 3, opened);
await page.click('#session details.sp-group details.sp-fold[data-fold^="o"] > summary');
await until(() => js(`document.querySelector('#session details.sp-group details.sp-fold[data-fold^="o"]').open`));
const out = await js(`document.querySelector('#session details.sp-group details.sp-fold[data-fold^="o"] pre')?.textContent || ''`);
check('a command\'s output opens under its line, as text', out.includes('--- PASS: TestHit_1') && out.includes('ok  \texample.com/project/internal/cache\t0.412s'), out);
await page.shot('session-groups-1440-open.png');
const k0 = (await groups())[0].key;
s.push('session');
await sleep(300);
state.name = 'steps';
s.push('pinned', 'thread-state', 'session');
await sleep(300);
const after = { groups: await groups(), out: await js(`!!document.querySelector('#session details.sp-group details.sp-fold[data-fold^="o"]')?.open`) };
check('what the reader opened stays open as slk draws the panel again', after.groups[0].key === k0 && after.groups[0].open && !after.groups[1].open && after.out, after);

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
await js(`(() => { for (const d of document.querySelectorAll('#session details[data-fold]')) d.open = false; const t = document.querySelector('#session .sp-scroll'); t.scrollTop = 0; return true; })()`);
await sleep(600);
await js(`(() => { window.__gToasts = []; const own = slk.toast; slk.toast = function (t, k) { window.__gToasts.push(String(t)); return own.call(this, t, k); }; return true; })()`);
await page.click('#session details.sp-group .sp-sum');
await until(async () => (await groups())[0].open);
const second = await js(`(() => { const s = document.querySelectorAll('#session details.sp-group > .sp-sum')[1]; s.scrollIntoView({ block: 'nearest' }); const r = s.getBoundingClientRect(); return { x: r.left + 20, y: r.top + r.height / 2, waits: slk.clickWaits(r.left + 20, r.top + r.height / 2) }; })()`);
page.refusedPress('a press on the second fold\'s row, which the reader\'s opening of the first just moved');
await page.mouse(second.x, second.y, true);
await until(() => js('window.__gToasts.length > 0'), 500);
const moved = { waits: second.waits, toasts: await js('window.__gToasts.slice()'), open: (await groups())[1].open };
check('a press on a row the reader\'s own opening of a fold just moved is refused, and the row stays folded', moved.waits > 0 && !moved.open && moved.toasts.includes('The page moved. Click again.'), moved);
await page.endHold();

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
