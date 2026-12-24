// The Claude Code panel's transcript as a turn comes, line by line
// (internal/gui/sessiongroups.go, sessionturns.go, session-tools.css,
// session.js), read beside T3 Code's agent thread: a tool call is one
// quiet line (its kind's icon, a verb, what it acts on in the line's own
// face, cut at the line's end and whole in its title; one that opens has
// a chevron at its end and wraps in place to its words whole, said
// once); a run of calls is one row, with the icon of what it says first;
// a turn has one tasks row, where its first to-do update came, which
// says the list as the last update left it and is never under a row or
// counted by one; his answer to an ask stands before the call it
// allowed; the transcript's last line says what runs
// now, under the one arc that turns; the turn's line stands under its
// prompt and says how long it works, then how long it worked, in the
// same place. From one line of the session's to the next, nothing above
// the transcript's end moves, and the finished call takes the place of
// the line that said it ran. A line the reader opened stays open, in
// place, when the next call folds it under a row. The page counts the
// running turn's time on while its clock agrees with slk's.
//
// The frames are the fake claude's "work in steps" turn after each of
// its lines (fixture/session/stream-04 to stream-32, the session part
// alone), a turn the reader interrupted, and a turn whose commands no
// line holds (stream-long). Shot at 1440, at 1100 where the panel is
// narrowest, and at 760. Run on lib.mjs's stub and headless Chrome;
// every name is invented.
//
//   node tools/pagetest/session-stream.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import path from 'node:path';
import { lookOf, stub, browser, check, done, sleep, fixture, shots } from './lib.mjs';

const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const fx = (st, n) => read('session', st, `${n}.html`);
const OPEN = quiet('thread-state').match(/data-thread="([^"]*)"/)[1];

// A frame is the session part alone: the sidebar and the thread's state
// beside it are those of the fixture in the frame's state.
const state = { name: 'stream-04' };
const beside = () => ({ 'session-working': 'steps-running', 'session-waits': 'steps-asks' })[fx(state.name, 'session').match(/data-state="([^"]*)"/)[1]] || 'steps';
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel-box'].map((n) => [n, () => read('merged', 'thread', `${n}.html`)])),
  head: () => quiet('head'),
  thread: () => quiet('thread'),
  box: () => quiet('box'),
  pinned: () => fx(beside(), 'pinned'),
  'thread-state': () => fx(beside(), 'thread-state'),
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
const shown = () => js(`(document.querySelector('#thread > .msgs')?.dataset.thread ?? '') === ${JSON.stringify(OPEN)} && !!document.querySelector('#session .sp-head .st')`);
// show has slk draw the frame name, and waits until the page drew it:
// the transcript's text is the frame's.
const show = async (name) => {
  state.name = name;
  s.push('head', 'thread', 'box', 'pinned', 'thread-state', 'session');
  await until(shown);
  const drawn = await until(() => js(`(() => {
    const want = new DOMParser().parseFromString(${JSON.stringify(fx(name, 'session'))}, 'text/html').querySelector('[data-slot="talk"]');
    return document.querySelector('#session .sp-scroll')?.textContent === want.textContent;
  })()`));
  await sleep(120);
  await page.endHold(); // slk drew another state under the reader's keys
  return drawn;
};
const frame = (n) => `stream-${String(n).padStart(2, '0')}`;

// lines is the transcript's lines as the reader has them, top to bottom:
// each its kind, its words, how far its top is from the transcript's
// first line (whatever the transcript is scrolled to) and its height.
const lines = () => js(`(() => {
  const talk = document.querySelector('#session .sp-scroll');
  const first = talk.firstElementChild?.getBoundingClientRect().top ?? 0;
  const words = (e) => (e.matches('details') ? e.querySelector('summary').innerText : e.textContent).replace(/\\s+/g, ' ').trim();
  return [...talk.children].map((e) => {
    const b = e.getBoundingClientRect();
    return { kind: e.className.split(' ').pop(), words: words(e), top: Math.round((b.top - first) * 10) / 10, height: Math.round(b.height * 10) / 10, open: e.open === true };
  });
})()`);
// calls is every call's line in view, and the line that says what runs
// now: its height, whether its verb is whole, whether what it acts on is
// cut, its title, and how its words are set.
const calls = () => js(`(() => {
  const talk = document.querySelector('#session .sp-scroll');
  const vis = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).display !== 'none';
  const rows = [...talk.querySelectorAll('details.sp-call > summary, p.sp-working, p.sp-wants')].filter(vis);
  return rows.map((r) => {
    const verb = r.querySelector('.sp-verb'), det = r.querySelector('.sp-det'), d = r.closest('details.sp-call');
    const cs = det ? getComputedStyle(det) : null, own = getComputedStyle(r);
    return {
      fold: d?.dataset.fold || '', verb: verb.textContent, height: Math.round(r.getBoundingClientRect().height * 10) / 10,
      verbWhole: verb.scrollWidth <= verb.clientWidth + 1, cut: !!det && det.scrollWidth > det.clientWidth, title: det?.title ?? '', det: det?.innerText ?? '',
      inside: !det || det.getBoundingClientRect().right <= talk.getBoundingClientRect().right,
      face: !cs || (cs.fontFamily === own.fontFamily && cs.fontWeight === '400' && cs.backgroundColor === 'rgba(0, 0, 0, 0)' && cs.textOverflow === 'ellipsis'),
      bold: r.querySelectorAll('b, code').length,
      // Its kind's icon is the line's first mark; a chevron that takes
      // room is at the line's end, after everything else on it.
      icon: !!r.firstElementChild?.matches('svg:not(.sp-chev)') && vis(r.firstElementChild),
      chev: (() => {
        const c = r.querySelector(':scope > .sp-chev');
        if (!vis(c)) return 'none';
        return c === r.lastElementChild && [...r.children].every((e) => e === c || !vis(e) || e.getBoundingClientRect().left < c.getBoundingClientRect().left) ? 'end' : 'start';
      })(),
      chevShows: Number(getComputedStyle(r.querySelector(':scope > .sp-chev') ?? r).opacity) === 1 && !!r.querySelector(':scope > .sp-chev'),
      chevTurned: !!r.querySelector(':scope > .sp-chev') && getComputedStyle(r.querySelector(':scope > .sp-chev')).transform !== 'none',
      open: d?.open === true, more: d?.dataset.opens === 'true', marked: d?.dataset.cut === 'true',
      // How often the call says the end of what it acts on (det is what
      // the line shows of it), and its words: how many, and how many are broken
      // inside (taller than the line).
      said: d && det?.title ? d.innerText.split(det.title.slice(-24)).length - 1 : 0,
      words: det ? det.querySelectorAll('.sp-w').length : 0, brokenWords: det ? [...det.querySelectorAll('.sp-w')].filter((w) => vis(w) && w.getBoundingClientRect().height > 30).length : 0,
      output: vis(d?.querySelector('.sp-outtext')),
    };
  });
})()`);
const turning = () => js(`[...document.querySelectorAll('#session .sp-scroll .spin')].filter((e) => e.getClientRects().length).length`);
const turnLine = () => js(`(() => { const p = document.querySelector('#session .sp-scroll .sp-turn'); return p ? p.textContent.replace(/\\s+/g, ' ').trim() : ''; })()`);
// tasks is the lines that hold a to-do list, each with its words, its
// place and whether it is a line of the transcript's own (under no row),
// and what every row of calls counts, whole.
const tasks = () => js(`(() => {
  const talk = document.querySelector('#session .sp-scroll'), first = talk.firstElementChild.getBoundingClientRect().top;
  return {
    rows: [...talk.querySelectorAll('details.sp-call')].filter((d) => d.querySelector('.sp-todos')).map((d) => ({
      says: d.querySelector('summary').textContent.replace(/\\s+/g, ' ').trim(), top: Math.round((d.getBoundingClientRect().top - first) * 10) / 10, own: d.parentElement === talk })),
    sums: [...talk.querySelectorAll('details.sp-group > summary .sp-sumw')].map((e) => e.textContent + ' | ' + e.title),
  };
})()`);
const inPanel = async () => {
  await page.asReader('(slk.session.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)');
  await page.key('l');
  await until(() => js('slk.session.active()'), 1000);
};
const toEnd = () => js(`(() => { const t = document.querySelector('#session .sp-scroll'); t.scrollTop = t.scrollHeight; return true; })()`);
const shut = () => js(`(() => { for (const x of document.querySelectorAll('#session details[data-fold][open]')) x.open = false; return true; })()`);
const sized = async (w, h = 900) => {
  await page.size(w, h);
  await page.endHold(); // a window made narrower holds the reader's next key
  await inPanel();
  await toEnd();
  await sleep(150);
};
// openFold opens the fold sel with a click, once what slk drew has been
// still for the press's still time; one that is open stays.
const openFold = async (sel) => {
  if (await js(`document.querySelector(${JSON.stringify(sel)})?.open !== false`)) return; // open, or not there: the rows say so
  await sleep(450);
  await page.click(`${sel} > summary`);
  await until(() => js(`document.querySelector(${JSON.stringify(sel)})?.open === true`), 1500);
  await sleep(150);
};
const shot = async (tag) => {
  await sleep(100);
  await page.shot(`session-stream-${tag}.png`);
};

if (look !== 't3') {
  await show('stream-09');
  check('slk: the panel does not show', !(await js("!!document.getElementById('session')?.getClientRects().length")));
  done();
}

await page.asReader(`slk.pinned.view('thread')`);

// ---------- from one line of the session's to the next, nothing above the end moves ----------
const frames = [];
for (let n = 4; n <= 32; n++) {
  const drawn = await show(frame(n));
  frames.push({ n, drawn, lines: await lines(), turning: await turning(), turn: await turnLine(), ticks: await js(`!!document.querySelector('#session .sp-scroll .sp-turn .sp-took')`), tasks: await tasks() });
  if ([4, 9, 12, 17, 20, 23, 27, 28, 31, 32].includes(n)) {
    await inPanel();
    await shot(`1440-${frame(n)}`);
  }
}
check('every frame of the turn was drawn', frames.every((f) => f.drawn), frames.filter((f) => !f.drawn).map((f) => f.n));
// The turn's end is drawn: his answer to its ask stands among its lines.
const answer = await js(`(() => {
  const p = document.querySelector('#session .sp-scroll > p.sp-answer'), c = document.querySelector('#session .sp-scroll > details.sp-call > summary');
  if (!p || !c) return null;
  const x = (e) => Math.round(e.querySelector('.sp-verb').getBoundingClientRect().left), det = getComputedStyle(p.querySelector('.sp-det'));
  return { says: p.textContent.replace(/\\s+/g, ' ').trim(), height: p.getBoundingClientRect().height, loud: p.querySelectorAll('b, code').length, wordsX: x(p), callX: x(c), mark: !!p.querySelector(':scope > svg.i'),
    face: det.fontFamily === getComputedStyle(c).fontFamily && det.fontWeight === '400' && det.backgroundColor === 'rgba(0, 0, 0, 0)', ink: getComputedStyle(p).color === getComputedStyle(c).color };
})()`);
check('his answer to the turn\'s ask is a quiet line in a call\'s shape: his mark, "Allowed: run git push origin fix-cache", 20 px, its words where a call\'s start, in a call\'s face and ink, with no bold name and no code face',
  answer?.says === 'Allowed: run git push origin fix-cache' && answer.height === 20 && answer.loud === 0 && answer.mark && answer.wordsX === answer.callX && answer.face && answer.ink, answer);
{
  // The answer comes where the line that asked stood, and the call it
  // allowed is the line after it.
  const of = (n) => frames.find((f) => f.n === n).lines, asked = of(27).at(-1), at = of(28).findIndex((l) => l.kind === 'sp-answer'), end = frames.at(-1).lines, last = end.findIndex((l) => l.kind === 'sp-answer');
  check('his answer stands before the call it allowed: once he allows it, "Allowed: run git push origin fix-cache" is where the line that asked stood and the call is the line under it, running, then done',
    asked.kind === 'sp-wants' && at === of(27).length - 1 && of(28)[at].top === asked.top && of(28)[at + 1]?.words === 'Running git push origin fix-cache' && end[last + 1]?.words === 'Ran git push origin fix-cache' && end[last + 1].kind === 'sp-call',
    { asked, allowed: of(28).slice(at), end: end.slice(last) });
}
// Each frame's lines as measured, beside the pictures.
fs.writeFileSync(path.join(shots, 'session-stream-lines.json'), JSON.stringify(frames.map((f) => ({ frame: f.n, turn: f.turn, lines: f.lines.map((l) => [l.top, l.height, l.kind, l.words]) }))));
// now is a frame's last line when it says what runs now, or waits.
const now = (f) => (['sp-working', 'sp-wants'].includes(f.lines.at(-1)?.kind) ? f.lines.at(-1) : null);
const moved = [];
const replaced = [];
for (let i = 0; i + 1 < frames.length; i++) {
  const a = frames[i], b = frames[i + 1];
  const above = now(a) ? a.lines.slice(0, -1) : a.lines;
  above.forEach((l, k) => {
    const next = b.lines[k];
    if (!next || next.top !== l.top || next.height !== l.height) moved.push({ from: a.n, to: b.n, line: l.words, was: [l.top, l.height], is: next ? [next.top, next.height] : null });
  });
  // What comes where the line of a running call stood, but for the
  // session's text: the call's own line, the run's row, or the next
  // line that runs.
  const ran = now(a), at = a.lines.length - 1;
  if (ran?.kind === 'sp-working' && ran.words !== 'Thinking' && b.lines[at] && b.lines[at].kind !== 'sp-text' && (b.lines[at].kind !== ran.kind || b.lines[at].words !== ran.words)) {
    replaced.push({ from: a.n, to: b.n, said: ran.words, by: b.lines[at].words, kind: b.lines[at].kind, same: b.lines[at].top === ran.top && b.lines[at].height === ran.height });
  }
}
check('from one line of the session\'s to the next, through the turn\'s 29 frames, no line above the transcript\'s end moves or changes its height: each keeps its distance from the transcript\'s first line',
  moved.length === 0, moved);
check('what follows a running call stands where its line stood, the same top and height: the call\'s own line when it is the first of its run, else the next line that runs, the call gone into the row above',
  replaced.length >= 8 && replaced.every((r) => r.same) && replaced.some((r) => r.kind === 'sp-call') && replaced.some((r) => r.kind === 'sp-working'), replaced);
check('while the turn works one thing turns in the transcript, on its last line; while it waits for the reader and once it ended nothing turns',
  frames.every((f) => f.turning === (f.n === 27 || f.n === 32 ? 0 : 1)) && frames.filter((f) => f.n !== 32).every((f) => !!now(f)) && !now(frames.at(-1)),
  frames.map((f) => [f.n, f.turning, f.lines.at(-1)?.kind]));
check('the turn\'s line stands under the prompt in every frame, the second line of the transcript at one place: it says how long the turn works and counts on, how long it had worked when it came to wait for the reader, standing still (the header and the card say it waits), and at the end how long it worked',
  frames.every((f) => f.lines[1]?.kind === 'sp-turn' && f.lines[1].top === frames[0].lines[1].top) && frames[0].turn === 'Working for 2 s' && frames.find((f) => f.n === 27).turn === 'Working for 11 s'
  && frames.find((f) => f.n === 31).turn === 'Working for 12 s' && frames.at(-1).turn === 'Worked for 12 s' && frames.every((f) => f.ticks === (f.n !== 27 && f.n !== 32)), frames.map((f) => [f.n, f.turn, f.ticks, f.lines[1]?.top]));
check('the last line says what the turn does now: Thinking after its text and while it updates its tasks, the call that runs in the present, what it wants to do while it waits',
  now(frames.find((f) => f.n === 4)).words === 'Thinking' && now(frames.find((f) => f.n === 9)).words === 'Reading internal/cache/cache_test.go' && now(frames.find((f) => f.n === 13)).words === 'Thinking' && now(frames.find((f) => f.n === 17)).words === 'Running go test ./internal/cache/'
  && now(frames.find((f) => f.n === 20)).words === 'Thinking' && now(frames.find((f) => f.n === 27)).words === 'Wants to run git push origin fix-cache', frames.map((f) => [f.n, now(f)?.words]));
{
  // The turn's two runs: the calls before its first to-do update, and the ones after.
  const row = (n, k) => frames.find((f) => f.n === n).lines[k]?.words;
  check('a run of calls is one row from its second call on, which counts on in place: it says two kinds, the commands, edits and agents before the rest, in the order they came, then how many other actions, and a failed call shows on it',
    row(7, 3) === 'Read internal/cache/cache.go' && row(9, 3) === 'Read 2 files' && row(13, 3) === 'Read 3 files and searched 1 time' && row(32, 3) === 'Read 3 files and searched 1 time'
    && /^Edited internal\/cache\/cache\.go \+\d+ −\d+$/.test(row(18, 5)) && /^Edited 1 file and ran 2 commands ?1 failed$/.test(row(20, 5)) && /^Edited 1 file, ran 2 commands and performed 1 other action ?1 failed$/.test(row(23, 5)),
    frames.map((f) => [f.n, f.lines[3]?.words, f.lines[5]?.words]));
  // The tasks row: one from the first update on.
  const from = frames.findIndex((f) => f.tasks.rows.length > 0), since = frames.slice(from), said = [...new Set(since.map((f) => f.tasks.rows[0]?.says))];
  check('from its first to-do update on the turn has one tasks row, a line of the transcript\'s own where that update came, at one place in every frame: it says the list as the last update left it ("Tasks 1/4", "3/4", "4/4" and the step in progress), no later update adds a line, and no row of calls holds or counts an update',
    frames[from]?.n === 13 && since.every((f) => f.tasks.rows.length === 1 && f.tasks.rows[0].own && f.tasks.rows[0].top === since[0].tasks.rows[0].top && f.lines[4]?.words === f.tasks.rows[0].says)
    && JSON.stringify(said) === JSON.stringify(['Tasks 1/4 · Fix the stale entry', 'Tasks 3/4 · Push the branch', 'Tasks 4/4']) && frames.every((f) => f.tasks.sums.every((t) => !/to-do/.test(t))),
    frames.map((f) => [f.n, f.tasks.rows, f.tasks.sums]));
}

// ---------- a line the reader opened stays open, in place, when the next call folds it ----------
await show(frame(18));
await inPanel();
const single = await lines();
const at = single.findIndex((l) => l.words.startsWith('Edited internal/cache/cache.go'));
await openFold('#session .sp-scroll > details.sp-call:last-of-type');
const opened = await lines();
await show(frame(20));
const folded = await lines();
const inRow = await js(`(() => { const g = document.querySelector('#session .sp-scroll > details.sp-group:last-of-type'), c = g?.querySelector('details.sp-call'); return { row: g?.open === true, line: c?.open === true, diff: !!c?.querySelector('.sp-diff')?.getClientRects().length }; })()`);
check('the edit is one line, and a click opens it to its lines', at > 0 && single[at].kind === 'sp-call' && !single[at].open && opened[at].open && opened[at].height > single[at].height + 30 && opened[at].top === single[at].top, { single: single.slice(-2), opened: opened.slice(-2) });
check('the next call folds it under a row with that call: the row comes open and the line stays open, its lines in view, at the place it had',
  folded[at]?.kind === 'sp-group' && inRow.row && inRow.line && inRow.diff && folded[at].top === opened[at].top, { folded: folded.slice(-3), inRow });
await shut();
// The tasks row, opened: the list, which the next update rewrites in place.
await show(frame(26));
await inPanel();
const list = () => js(`(() => { const d = [...document.querySelectorAll('#session .sp-scroll > details.sp-call')].find((x) => x.querySelector('.sp-todos')); return { open: d?.open === true, fold: d?.dataset.fold, shown: !!d?.querySelector('.sp-todos')?.getClientRects().length, states: [...(d?.querySelectorAll('.sp-todos li') ?? [])].map((li) => li.dataset.status) }; })()`);
const row = async () => (await lines()).find((l) => l.words.startsWith('Tasks '));
const shutRow = await row();
await openFold('#session .sp-scroll > details.sp-call');
const openRow = { ...(await row()), list: await list() };
await shot('1440-task-open');
await show(frame(30));
const nextRow = { ...(await row()), list: await list() };
check('the tasks row says "Tasks 3/4" and the step in progress, and a click opens it to the list',
  shutRow?.words === 'Tasks 3/4 · Push the branch' && !shutRow.open && openRow.open && openRow.list.shown && openRow.height > shutRow.height + 60 && openRow.top === shutRow.top
  && JSON.stringify(openRow.list.states) === JSON.stringify(['completed', 'completed', 'completed', 'in_progress']), { shutRow, openRow });
check('the next update comes into the open row: the same fold at the same place, still open, now "Tasks 4/4" with every entry done, as tall as it was',
  nextRow.words === 'Tasks 4/4' && nextRow.open && nextRow.list.fold === openRow.list.fold && nextRow.top === openRow.top && nextRow.height === openRow.height && nextRow.list.states.every((st) => st === 'completed') && nextRow.list.states.length === 4, { openRow, nextRow });
await shut();

// ---------- a call is one quiet line, whatever its command's length ----------
const widths = {};
for (const w of [1440, 1100, 760]) {
  await sized(w);
  await show('stream-long');
  await openFold('#session .sp-scroll > details.sp-group');
  await toEnd();
  await sleep(100);
  widths[w] = await calls();
  await shot(`${w}-long`);
  if (w !== 1440) await shut();
}
await sized(1440);
const LONG = `cd /work/project && GOFLAGS=-mod=mod go test -race -count=1 -run 'TestCache(Hit|Miss|Evict)$' ./internal/cache/... ./internal/kiosk/... 2>&1 | tee /tmp/kiosk-cache-test.log | grep -E '^(--- FAIL|FAIL|ok)' | sort | uniq -c`;
const each = (fn) => Object.entries(widths).filter(([, rows]) => !(rows.length === 5 && rows.every(fn))).map(([w, rows]) => [w, rows.filter((r) => !fn(r))]);
check('at 1440, in a window 1100 wide and at 760, each of the five calls is one line (20 px), the long commands among them',
  each((r) => r.height === 20).length === 0, each((r) => r.height === 20));
check('the verb is never the part that is cut, and what the call acts on is cut at the line\'s end, inside the transcript',
  each((r) => r.verbWhole && r.inside).length === 0 && Object.values(widths).every((rows) => rows[0].cut && rows.at(-1).cut), each((r) => r.verbWhole && r.inside));
check('what it acts on is in the line\'s own face and ink: no bold name, no code face, no ground, an ellipsis where it is cut',
  each((r) => r.face && r.bold === 0).length === 0, each((r) => r.face && r.bold === 0));
check('its title holds it whole: the long command, all three lines of the one that has three, the file\'s whole path',
  each((r) => r.title.length >= r.det.replace(/…$/, '').length).length === 0 && widths[1440][0].title === LONG && widths[1440][1].title.split('\n').length === 3 && widths[1440][2].title.startsWith('/work/project/internal/kiosk/'),
  widths[1440].map((r) => [r.det, r.title]));
check('every call\'s line starts with its kind\'s icon, whether it opens or not, and one that opens has a chevron at its end: the commands and the edit open, the agent\'s call opens once its line cuts its task, and the line that runs has the arc and no chevron',
  Object.values(widths).every((rows) => rows.every((r) => r.icon) && rows.slice(0, 3).every((r) => r.more && r.chev === 'end') && rows[3].chev === (rows[3].cut ? 'end' : 'none') && rows[3].marked === rows[3].cut && rows[4].chev === 'none')
  && widths[760][3].cut, Object.fromEntries(Object.entries(widths).map(([w, rows]) => [w, rows.map((r) => [r.verb, r.icon, r.chev, r.cut])])));

// The chevron shows under the pointer and on an open line, turned.
await openFold('#session .sp-scroll > details.sp-group');
const before = await lines();
const rowAt = await js(`(() => { const b = document.querySelector('#session details.sp-call[data-fold="c2"] > summary').getBoundingClientRect(); return [b.left + 30, b.top + b.height / 2]; })()`);
await page.mouse(rowAt[0], rowAt[1] + 300);
await sleep(200);
const rest = (await calls())[0];
await page.mouse(rowAt[0], rowAt[1]);
await sleep(200);
const under = (await calls())[0];
await shot('1440-hover');
await page.mouse(rowAt[0], rowAt[1] + 300);
await sleep(200);
check('the chevron of a line that opens is out of sight until the pointer is on the line, and takes its room either way: the line\'s words do not move',
  rest.chev === 'end' && !rest.chevShows && under.chevShows && !under.chevTurned && under.det === rest.det && under.height === 20, { rest, under });

// It opens in place: the command whole, said once, and its output.
await openFold('#session details.sp-call[data-fold="c2"]');
const open = (await calls())[0];
await toEnd();
await shot('1440-long-open');
check('a click on the long command\'s line opens it in place: the line wraps to the command whole, which the call says once (no copy of it under the line), broken between its words only, with its output under it, the chevron shown and turned, and the lines above where they were',
  open.open && open.height > 20 && open.det === LONG && open.said === 1 && open.words > 20 && open.brokenWords === 0 && open.output && open.icon && open.chev === 'end' && open.chevShows && open.chevTurned && (await lines())[3].top === before[3].top, open);
await sized(760);
await openFold('#session details.sp-call[data-fold="c5"]');
const agent = (await calls())[3];
await toEnd();
await shot('760-long-open');
check('at 760 the agent\'s call, its task cut, opens in place to the task whole, said once', agent.open && agent.det.startsWith('Compare the three caching strategies') && agent.det.endsWith('offline mode') && agent.said === 1 && agent.height > 20 && agent.brokenWords === 0, agent);
await sized(1440);
await shut();

// ---------- the turn ended, and one the reader interrupted ----------
await show('stream-long-ended');
await inPanel();
await shot('1440-long-ended');
const ended = { lines: await lines(), turning: await turning() };
check('the ended turn: its line under the prompt says how long it worked, its calls are rows and lines, and nothing turns',
  ended.lines[1].kind === 'sp-turn' && ended.lines[1].words === 'Worked for 41 s' && ended.turning === 0 && ended.lines[3].words === 'Ran 2 commands, edited 1 file and performed 1 other action' && ended.lines[5].words.startsWith('Ran rsync -az'), ended);
await show('stream-interrupted');
await inPanel();
await shot('1440-interrupted');
const stopped = { lines: await lines(), turning: await turning(), call: await js(`(() => {
  const c = [...document.querySelectorAll('#session .sp-scroll details.sp-call > summary')].at(-1), p = document.querySelector('#session .sp-scroll .sp-turn');
  return { triangles: c.querySelectorAll('.sp-failed').length, quiet: getComputedStyle(c).color === getComputedStyle(p).color };
})()`) };
check('a turn the reader interrupted says so in its line, under the prompt, and the command it stopped says "Stopped sleep 6" in the quiet ink, with no triangle and no "failed": his own interrupt is no failure',
  stopped.lines[1].kind === 'sp-turn' && stopped.lines[1].words === 'Interrupted after 12 s' && stopped.turning === 0 && stopped.lines.some((l) => l.kind === 'sp-call' && l.words === 'Stopped sleep 6') && stopped.call.triangles === 0 && stopped.call.quiet, stopped);

// ---------- the page counts the running turn on, while its clock agrees with slk's ----------
const far = await (async () => {
  await show(frame(17));
  await sleep(1300);
  return turnLine();
})();
check('a page whose clock is not slk\'s shows slk\'s own figure and counts nothing', far === 'Working for 7 s', far);
const AT = Number(fx(frame(9), 'session').match(/data-now="(\d+)"/)[1]);
await js(`(() => { window.__realNow = Date.now; Date.now = () => ${AT} * 1000 + 300; return true; })()`);
await show(frame(9));
const drawnAt = await turnLine();
await js(`(() => { Date.now = () => ${AT + 3} * 1000 + 300; return true; })()`);
const counted = await until(async () => (await turnLine()) === 'Working for 7 s', 2500);
await js(`(() => { Date.now = () => ${AT + 61} * 1000 + 300; return true; })()`);
const minutes = await until(async () => (await turnLine()) === 'Working for 1 min 5 s', 2500);
await js(`(() => { Date.now = window.__realNow; return true; })()`);
check('a page whose clock is slk\'s counts the turn on each second, in slk\'s words: 4 s as drawn, 7 s three seconds on, 1 min 5 s a minute after', drawnAt === 'Working for 4 s' && counted && minutes, { drawnAt, counted, minutes, is: await turnLine() });

done();
