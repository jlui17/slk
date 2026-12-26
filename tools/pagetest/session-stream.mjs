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
// A line of work is the fold of its stretch's work (sessionturns.go;
// session.js, settleTurns), as T3 Code's "Worked for 12s" is: open
// while the stretch runs, and when it ends the work folds under the
// line over a moment, so it reads as his message, the line and the
// reply. A stretch is what the session did between one of his messages
// and his next, or the turn's end: each of his messages has one line
// under it. Calls that failed under a shut line are a count on it. A
// line with nothing under it goes when its stretch ends, by the fold's
// own rules. The fold waits while he reads the work (a line of it he
// opened, the keyboard or a selection in it, the work in his view when
// he has scrolled up) and folds when he leaves, or at his next message.
// With the transcript taller than the panel and at its end the reply
// stays where it stood; scrolled up with the work above his view, the
// line at the view's top stays. The fold opens by a click and by o,
// which turns the line the keyboard is on, or else the newest line in
// view that opens, and the key line names what o does to that line.
//
// The frames are the fake claude's "work in steps" turn after each of
// its lines (fixture/session/stream-04 to stream-32, the session part
// alone), a turn the reader interrupted, one that failed, a turn whose
// commands no line holds (stream-long), a reply with no work
// (stream-reply), his message in the middle of a turn
// (stream-sent-in-turn) and a turn that left work in the background
// (stream-background). Shot at 1440, at 1100 where the panel is
// narrowest, and at 760. Run on lib.mjs's stub and headless Chrome;
// every name is invented.
//
//   node tools/pagetest/session-stream.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import path from 'node:path';
import { lookOf, stub, browser, check, done, sleep, fixture, shots, turnTimed } from './lib.mjs';

const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const fx = (st, n) => read('session', st, `${n}.html`);
const OPEN = quiet('thread-state').match(/data-thread="([^"]*)"/)[1];

// A frame is the session part alone: the sidebar and the thread's state
// beside it are those of the fixture in the frame's state.
const state = { name: 'stream-04', session: null };
const beside = () => ({ 'session-working': 'steps-running', 'session-waits': 'steps-asks' })[fx(state.name, 'session').match(/data-state="([^"]*)"/)[1]] || 'steps';
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel-box'].map((n) => [n, () => read('merged', 'thread', `${n}.html`)])),
  head: () => quiet('head'),
  thread: () => quiet('thread'),
  box: () => quiet('box'),
  pinned: () => fx(beside(), 'pinned'),
  'thread-state': () => fx(beside(), 'thread-state'),
  session: () => state.session ?? fx(state.name, 'session'),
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
// html is the session part where it is not the frame's own (a frame the
// check made longer).
const show = async (name, html = null) => {
  [state.name, state.session] = [name, html];
  s.push('head', 'thread', 'box', 'pinned', 'thread-state', 'session');
  await until(shown);
  const drawn = await until(() => js(`(() => {
    const want = new DOMParser().parseFromString(${JSON.stringify(turnTimed(html ?? fx(name, 'session')))}, 'text/html').querySelector('[data-slot="talk"]');
    return document.querySelector('#session .sp-scroll')?.textContent === want.textContent;
  })()`));
  await sleep(120).then(() => until(() => js("!document.querySelector('#session .sp-holds')"))); // and a glide to the new line has ended (session.js, hold)
  return drawn;
};
const frame = (n) => `stream-${String(n).padStart(2, '0')}`;

// lines is the transcript's lines as the reader has them, top to bottom:
// each its kind, its words, how far its top is from the transcript's
// first line (whatever the transcript is scrolled to) and its height.
// A fold is its line and, open, the lines of its work; one slk drew
// gone and the page no longer shows is no line.
const FLAT = `(talk) => [...talk.children].flatMap((e) => (!e.matches('details.sp-turnfold') ? [e] : !e.getClientRects().length ? [] : [e.firstElementChild, ...(e.open ? e.lastElementChild.children : [])]))`;
const lines = () => js(`(() => {
  const talk = document.querySelector('#session .sp-scroll');
  const first = talk.firstElementChild?.getBoundingClientRect().top ?? 0;
  const words = (e) => (e.matches('details') ? e.querySelector('summary').innerText : e.textContent).replace(/\\s+/g, ' ').trim();
  return (${FLAT})(talk).map((e) => {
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
      says: d.querySelector('summary').textContent.replace(/\\s+/g, ' ').trim(), top: Math.round((d.getBoundingClientRect().top - first) * 10) / 10, own: d.parentElement.matches('.sp-scroll, .sp-turnwork') })),
    sums: [...talk.querySelectorAll('details.sp-group > summary .sp-sumw')].map((e) => e.textContent + ' | ' + e.title),
  };
})()`);
const inPanel = async () => {
  await page.asReader('(slk.session.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)');
  await page.key('l');
  await until(() => js('slk.session.active()'), 1000);
};
const toEnd = () => js(`(() => { const t = document.querySelector('#session .sp-scroll'); t.scrollTop = t.scrollHeight; return true; })()`);
const shut = () => js(`(() => { for (const x of document.querySelectorAll('#session details[data-fold][open]:not(.sp-turnfold)')) x.open = false; return true; })()`);
// The turn's fold, the transcript's last: whether it is open, and when
// it has come to rest shut.
const TURN = `[...document.querySelectorAll('#session details.sp-turnfold')].at(-1)`;
const turnOpen = () => js(`${TURN}?.open === true`);
const folded = (ms = 1500) => until(async () => !(await turnOpen()), ms);
const sized = async (w, h = 900) => {
  await page.size(w, h);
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
// INK is a colour of the look as the page computes it.
const INK = `(v) => { const i = document.createElement('i'); i.style.color = 'var(' + v + ')'; document.body.append(i); const c = getComputedStyle(i).color; i.remove(); return c; }`;
// amber is every mark of a failure in view in the transcript: what it
// says, whether it has the triangle, and whether it is the failure's amber.
const amber = () => js(`[...document.querySelectorAll('#session .sp-scroll :is(.sp-failed, .sp-error)')].filter((e) => e.checkVisibility()).map((e) => ({ says: e.textContent.replace(/\\s+/g, ' ').trim(), triangle: !!e.querySelector('svg path'), amber: getComputedStyle(e).color === (${INK})('--pn-amber'), title: e.title }))`);
// oSays is what the key line says o does, "Open" or "Fold" ("" when it
// names no o), and ringOn the words of the transcript's line the
// keyboard is on.
const oSays = () => js(`[...document.querySelectorAll('#hints > *')].map((h) => h.textContent.replace(/\\s+/g, ' ').trim().match(/^o ?(Open|Fold)$/)?.[1]).find(Boolean) ?? ''`);
const ringOn = () => js(`(() => { const a = document.activeElement; return a?.matches('#session .sp-scroll summary') ? a.textContent.replace(/\\s+/g, ' ').trim() : ''; })()`);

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
  if (n === 32) await folded(); // the turn ended: its work folds, over a moment
  frames.push({ n, drawn, lines: await lines(), turning: await turning(), turn: await turnLine(), ticks: await js(`!!document.querySelector('#session .sp-scroll .sp-turn .sp-took')`), tasks: await tasks() });
  if ([4, 9, 12, 17, 20, 23, 27, 28, 31, 32].includes(n)) {
    await inPanel();
    await shot(`1440-${frame(n)}`);
  }
}
check('every frame of the turn was drawn', frames.every((f) => f.drawn), frames.filter((f) => !f.drawn).map((f) => f.n));
// The turn has ended and its work is folded under its line: the
// transcript is his prompt, the line and the reply, and the call that
// failed under the line is a count on it.
{
  const end = frames.at(-1).lines, marks = await amber();
  const count = await js(`(() => { const c = document.querySelector('#session summary.sp-turn > .sp-failed'); return !!c && c.previousElementSibling?.textContent === 'Worked for 12 s' && !!c.nextElementSibling?.matches('.sp-chev'); })()`);
  check('when the turn ends its work folds under its line: the transcript reads as his prompt, the line where it stood, now "Worked for 12 s", and the reply. The call that failed under the shut line is a count on the line, after its words and before its chevron: "1 failed" with the triangle, in the failure\'s amber, the one mark of a failure in view',
    end.map((l) => l.kind).join() === 'sp-you,sp-turn,sp-text' && /^Worked for 12 s ?1 failed$/.test(end[1].words) && end[1].top === frames[0].lines[1].top && end[1].height === 18 && end[2].words.startsWith('Pushed.')
    && count && marks.length === 1 && marks[0].says === '1 failed' && marks[0].triangle && marks[0].amber, { end, count, marks });
}
await inPanel();
await page.mouse(5, 5, false);
await sleep(150);
{
  const rest = await js(`(() => {
    const s = document.querySelector('#session details.sp-turnfold > summary'), c = s.querySelector('.sp-chev'), w = c.previousElementSibling.getBoundingClientRect(), b = c.getBoundingClientRect();
    return { shows: Number(getComputedStyle(c).opacity), turned: getComputedStyle(c).transform !== 'none', after: Math.round((b.left - w.right) * 10) / 10, ink: getComputedStyle(c).color === getComputedStyle(s).color };
  })()`);
  check('the shut line of an ended turn shows its chevron at rest, right after what the line says, not turned, in the line\'s ink, as T3 Code\'s "Worked for 12s" line does: it is the one line that holds a turn\'s work',
    rest.shows === 1 && !rest.turned && rest.after >= 0 && rest.after <= 8 && rest.ink, rest);
  // The line's box is a call's: the ring is round its words and chevron.
  const box = await js(`(() => {
    const d = document.querySelector('#session details.sp-turnfold'), s = d.firstElementChild, call = getComputedStyle(document.querySelector('#session .sp-sum')), own = getComputedStyle(s);
    const b = s.getBoundingClientRect(), r1 = (x) => Math.round(x * 10) / 10, same = (k) => own[k] === call[k];
    return { left: r1(s.firstElementChild.getBoundingClientRect().left - b.left), right: r1(b.right - s.lastElementChild.getBoundingClientRect().right), rule: r1(d.getBoundingClientRect().right - b.right), height: b.height,
      asACall: ['paddingLeft', 'paddingRight', 'marginLeft', 'marginRight', 'borderTopLeftRadius'].every(same), ground: own.backgroundColor === (${INK})('--ground') };
  })()`);
  check('the line\'s box, which the focus ring goes round, is a call\'s: its words and its chevron, 4 px wider at the left and 6 px at the right, with a call\'s padding and corners, and the rule runs on from after it to the transcript\'s edge',
    box.left === 4 && box.right === 6 && box.asACall && box.ground && box.rule > 100 && box.height === 18, box);
}
await shot('1440-folded');
// A click on the line opens it: his answer to its ask stands among its lines.
await openFold('#session details.sp-turnfold');
const endOpen = await lines();
await shot('1440-folded-open');
{
  const end = frames.at(-1).lines, was = frames.at(-2).lines;
  const failed = await js(`[...document.querySelectorAll('#session .sp-scroll summary')].filter((r) => r.checkVisibility() && /go vet/.test(r.textContent)).length`);
  const chev = await js(`(() => { const c = document.querySelector('#session details.sp-turnfold > summary > .sp-chev'); return !!c && c === c.parentElement.lastElementChild && getComputedStyle(c).transform !== 'none' && Number(getComputedStyle(c).opacity) === 1; })()`);
  check('a click on the turn\'s line opens its work under it: every line of the work where it stood while the turn ran, the chevron after the line\'s words, turned, and the failed call in its row there, not a second time under the line',
    endOpen.length === was.length - 1 && endOpen.every((l, k) => l.top === was[k].top && l.height === was[k].height) && endOpen[1].words === end[1].words && chev && failed === 0 && endOpen.some((l) => /1 failed$/.test(l.words)),
    { endOpen, was, chev, failed });
}
const answer = await js(`(() => {
  const p = document.querySelector('#session .sp-scroll p.sp-answer'), c = document.querySelector('#session .sp-turnwork > details.sp-call > summary');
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
  const of = (n) => frames.find((f) => f.n === n).lines, asked = of(27).at(-1), at = of(28).findIndex((l) => l.kind === 'sp-answer'), end = endOpen, last = end.findIndex((l) => l.kind === 'sp-answer');
  check('his answer stands before the call it allowed: once he allows it, "Allowed: run git push origin fix-cache" is where the line that asked stood and the call is the line under it, running, then done',
    asked.kind === 'sp-wants' && at === of(27).length - 1 && of(28)[at].top === asked.top && of(28)[at + 1]?.words === 'Running git push origin fix-cache' && end[last + 1]?.words === 'Ran git push origin fix-cache' && end[last + 1].kind === 'sp-call',
    { asked, allowed: of(28).slice(at), end: end.slice(last) });
}
// ---------- o turns the line the keyboard is on, else the newest line in view that opens ----------
// The click left the keyboard on the turn's line, which is open.
{
  const onOpen = { says: await oSays(), ring: await ringOn(), open: await turnOpen() };
  await page.key('o');
  await folded();
  await sleep(150);
  const onShut = { says: await oSays(), ring: await ringOn(), open: await turnOpen() };
  await page.key('o');
  await until(turnOpen, 1500);
  await shot('1440-folded-o');
  const again = { says: await oSays(), ring: await ringOn(), open: await turnOpen() };
  check('the key line names what o does to the line the keyboard is on: on the open line of work it says "o Fold" and o folds that line; on the shut line it says "o Open" and o opens it, the keyboard on the line throughout',
    onOpen.open && onOpen.says === 'Fold' && onOpen.ring.startsWith('Worked for 12 s') && !onShut.open && onShut.says === 'Open' && onShut.ring === onOpen.ring && again.open && again.says === 'Fold' && again.ring === onOpen.ring, { onOpen, onShut, again });
}
// A click on the open line folds the work again.
await page.click('#session details.sp-turnfold > summary');
await folded();
{
  const again = await lines();
  check('a click on the open line folds the work again: the prompt, the line and the reply', !(await turnOpen()) && again.map((l) => l.kind).join() === 'sp-you,sp-turn,sp-text', again);
}
// With the keyboard on no line o turns the newest line in view that
// opens: the shut line of work, and with the work open the newest line
// under it that opens.
await inPanel();
{
  const PUSH = `[...document.querySelectorAll('#session .sp-turnwork > details.sp-call')].at(-1)`;
  const none = { says: await oSays(), ring: await ringOn() };
  await page.key('o');
  await until(turnOpen, 1500);
  await sleep(150);
  const turned = { says: await oSays(), ring: await ringOn(), open: await turnOpen(), push: await js(`(${PUSH}).open`) };
  await page.key('o');
  await sleep(150);
  const under = { says: await oSays(), open: await turnOpen(), push: await js(`(${PUSH}).open`), line: await js(`(${PUSH}).querySelector('summary').textContent.replace(/\\s+/g, ' ').trim()`) };
  check('with the keyboard on no line the key line says "o Open" for the newest line in view that opens, the shut line of work, and o opens it; the newest line that opens is then the last call under it, shut, so the key line says "o Open" again, and o opens that call and says "o Fold"',
    none.says === 'Open' && none.ring === '' && turned.open && turned.ring === '' && !turned.push && turned.says === 'Open' && under.open && under.push && under.says === 'Fold' && under.line.startsWith('Ran git push origin fix-cache'), { none, turned, under });
}
await shut();
await page.click('#session details.sp-turnfold > summary');
await folded();
await inPanel();
// Each frame's lines as measured, beside the pictures.
fs.writeFileSync(path.join(shots, 'session-stream-lines.json'), JSON.stringify(frames.map((f) => ({ frame: f.n, turn: f.turn, lines: f.lines.map((l) => [l.top, l.height, l.kind, l.words]) }))));
// now is a frame's last line when it says what runs now, or waits.
const now = (f) => (['sp-working', 'sp-wants'].includes(f.lines.at(-1)?.kind) ? f.lines.at(-1) : null);
const moved = [];
const replaced = [];
// Through the frames in which the turn runs: at its end the work folds.
for (let i = 0; i + 2 < frames.length; i++) {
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
check('from one line of the session\'s to the next, through the 28 frames in which the turn runs, no line above the transcript\'s end moves or changes its height: each keeps its distance from the transcript\'s first line',
  moved.length === 0, moved);
check('what follows a running call stands where its line stood, the same top and height: the call\'s own line when it is the first of its run, else the next line that runs, the call gone into the row above',
  replaced.length >= 8 && replaced.every((r) => r.same) && replaced.some((r) => r.kind === 'sp-call') && replaced.some((r) => r.kind === 'sp-working'), replaced);
check('while the turn works one thing turns in the transcript, on its last line; while it waits for the reader and once it ended nothing turns',
  frames.every((f) => f.turning === (f.n === 27 || f.n === 32 ? 0 : 1)) && frames.filter((f) => f.n !== 32).every((f) => !!now(f)) && !now(frames.at(-1)),
  frames.map((f) => [f.n, f.turning, f.lines.at(-1)?.kind]));
check('the turn\'s line stands under the prompt in every frame, the second line of the transcript at one place: it says how long the turn works and counts on, how long it had worked when it came to wait for the reader, standing still (the header and the card say it waits), and at the end how long it worked',
  frames.every((f) => f.lines[1]?.kind === 'sp-turn' && f.lines[1].top === frames[0].lines[1].top) && frames[0].turn === 'Working for 2 s' && frames.find((f) => f.n === 27).turn === 'Working for 11 s'
  && frames.find((f) => f.n === 31).turn === 'Working for 12 s' && /^Worked for 12 s ?1 failed$/.test(frames.at(-1).turn) && frames.every((f) => f.ticks === (f.n !== 27 && f.n !== 32)), frames.map((f) => [f.n, f.turn, f.ticks, f.lines[1]?.top]));
check('the last line says what the turn does now: Thinking after its text and while it updates its tasks, the call that runs in the present, what it wants to do while it waits',
  now(frames.find((f) => f.n === 4)).words === 'Thinking' && now(frames.find((f) => f.n === 9)).words === 'Reading internal/cache/cache_test.go' && now(frames.find((f) => f.n === 13)).words === 'Thinking' && now(frames.find((f) => f.n === 17)).words === 'Running go test ./internal/cache/'
  && now(frames.find((f) => f.n === 20)).words === 'Thinking' && now(frames.find((f) => f.n === 27)).words === 'Wants to run git push origin fix-cache', frames.map((f) => [f.n, now(f)?.words]));
{
  // The turn's two runs: the calls before its first to-do update, and the ones after.
  const row = (n, k) => frames.find((f) => f.n === n).lines[k]?.words;
  check('a run of calls is one row from its second call on, which counts on in place: it says two kinds, the commands, edits and agents before the rest, in the order they came, then how many other actions, and a failed call shows on it',
    row(7, 3) === 'Read internal/cache/cache.go' && row(9, 3) === 'Read 2 files' && row(13, 3) === 'Read 3 files and searched 1 time' && endOpen[3]?.words === 'Read 3 files and searched 1 time'
    && /^Edited internal\/cache\/cache\.go \+\d+ −\d+$/.test(row(18, 5)) && /^Edited 1 file and ran 2 commands ?1 failed$/.test(row(20, 5)) && /^Edited 1 file, ran 2 commands and performed 1 other action ?1 failed$/.test(row(23, 5)),
    frames.map((f) => [f.n, f.lines[3]?.words, f.lines[5]?.words]));
  // The tasks row: one from the first update on.
  const from = frames.findIndex((f) => f.tasks.rows.length > 0), since = frames.slice(from, -1), said = [...new Set(since.map((f) => f.tasks.rows[0]?.says))];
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
await openFold('#session .sp-turnwork > details.sp-call:last-of-type');
const opened = await lines();
await show(frame(20));
const inFold = await lines();
const inRow = await js(`(() => { const g = document.querySelector('#session .sp-turnwork > details.sp-group:last-of-type'), c = g?.querySelector('details.sp-call'); return { row: g?.open === true, line: c?.open === true, diff: !!c?.querySelector('.sp-diff')?.getClientRects().length }; })()`);
check('the edit is one line, and a click opens it to its lines', at > 0 && single[at].kind === 'sp-call' && !single[at].open && opened[at].open && opened[at].height > single[at].height + 30 && opened[at].top === single[at].top, { single: single.slice(-2), opened: opened.slice(-2) });
check('the next call folds it under a row with that call: the row comes open and the line stays open, its lines in view, at the place it had',
  inFold[at]?.kind === 'sp-group' && inRow.row && inRow.line && inRow.diff && inFold[at].top === opened[at].top, { folded: inFold.slice(-3), inRow });
await shut();
// The tasks row, opened: the list, which the next update rewrites in place.
await show(frame(26));
await inPanel();
const list = () => js(`(() => { const d = [...document.querySelectorAll('#session .sp-turnwork > details.sp-call')].find((x) => x.querySelector('.sp-todos')); return { open: d?.open === true, fold: d?.dataset.fold, shown: !!d?.querySelector('.sp-todos')?.getClientRects().length, states: [...(d?.querySelectorAll('.sp-todos li') ?? [])].map((li) => li.dataset.status) }; })()`);
const row = async () => (await lines()).find((l) => l.words.startsWith('Tasks '));
const shutRow = await row();
await openFold('#session .sp-turnwork > details.sp-call');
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
const rooms = {}; // how wide the transcript is in a window of each width
for (const w of [1440, 1100, 760]) {
  await sized(w);
  rooms[w] = await js(`document.querySelector('#session .sp-scroll').clientWidth`);
  await show('stream-long');
  await openFold('#session .sp-turnwork > details.sp-group');
  await toEnd();
  await sleep(100);
  widths[w] = await calls();
  await shot(`${w}-long`);
  if (w !== 1440) await shut();
}
await sized(1440);
check(`the panel is narrowest in a window 1100 wide, where it stands beside the thread (its transcript ${rooms[1100]} px wide), and wider both at 1440 (${rooms[1440]} px) and at 760, where it stands under the thread (${rooms[760]} px): what a line has room for is least at 1100`,
  rooms[1100] < rooms[760] && rooms[1100] < rooms[1440], rooms);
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
await openFold('#session .sp-turnwork > details.sp-group');
const before = await lines();
const rowAt = await js(`(() => { const b = document.querySelector('#session details.sp-call[data-fold="c2"] > summary').getBoundingClientRect(); return [b.left + 30, b.top + b.height / 2]; })()`);
await page.mouse(rowAt[0], rowAt[1] + 300);
await sleep(200);
const rest = (await calls())[0];
await page.mouse(rowAt[0], rowAt[1]);
await sleep(200).then(page.eased);
const under = (await calls())[0];
await shot('1440-hover');
await page.mouse(rowAt[0], rowAt[1] + 300);
await sleep(200);
check('the chevron of a line that opens is out of sight until the pointer is on the line, and takes its room either way: the line\'s words do not move',
  rest.chev === 'end' && !rest.chevShows && under.chevShows && !under.chevTurned && under.det === rest.det && under.height === 20, { rest, under });

// It opens in place: the command whole, said once, and its output.
await openFold('#session details.sp-call[data-fold="c2"]').then(page.eased);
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
await show('stream-long-ended'); // the turn of stream-long ends here: its work folds
await folded();
await inPanel();
await shot('1440-long-ended');
const ended = { lines: await lines(), turning: await turning(), hint: await js(`document.getElementById('keys')?.textContent ?? ''`) };
check('the ended turn reads as his prompt, its line and the reply: the line says how long it worked, its work is folded under it, and nothing turns',
  ended.lines.map((l) => l.kind).join() === 'sp-you,sp-turn,sp-text' && ended.lines[1].words === 'Worked for 41 s' && ended.lines[2].words === 'The build is on staging.' && ended.turning === 0, ended);
await page.key('o');
await until(turnOpen, 1500);
const byKey = { open: await turnOpen(), lines: await lines() };
check('o opens the turn\'s work, the one line in view that opens: its calls are rows and lines under the line, and the line and the reply say what they said',
  byKey.open && byKey.lines[1].words === 'Worked for 41 s' && byKey.lines[1].top === ended.lines[1].top && byKey.lines[3]?.words === 'Ran 2 commands, edited 1 file and performed 1 other action' && byKey.lines[5]?.words.startsWith('Ran rsync -az')
  && byKey.lines.at(-1).words === 'The build is on staging.', byKey);
await shot('1440-long-ended-open');
await show('stream-interrupted');
await inPanel();
await shot('1440-interrupted');
const stopped = { lines: await lines(), turning: await turning(), open: await turnOpen(), call: await js(`(() => {
  const c = [...document.querySelectorAll('#session .sp-scroll details.sp-call > summary')].at(-1), p = document.querySelector('#session .sp-scroll .sp-turn');
  return { triangles: c.querySelectorAll('.sp-failed').length, quiet: getComputedStyle(c).color === getComputedStyle(p).color, chevron: !!p.querySelector(':scope > .sp-chev') };
})()`) };
check('a turn the reader interrupted says so in its line, under the prompt, and its work stays open under it, as slk draws it: the command it stopped says "Stopped sleep 6" in the quiet ink, with no triangle and no "failed": his own interrupt is no failure',
  stopped.lines[1].kind === 'sp-turn' && stopped.lines[1].words === 'Interrupted after 12 s' && stopped.open && stopped.call.chevron && stopped.turning === 0 && stopped.lines.some((l) => l.kind === 'sp-call' && l.words === 'Stopped sleep 6') && stopped.call.triangles === 0 && stopped.call.quiet, stopped);
await page.click('#session details.sp-turnfold > summary');
await folded();
await show('stream-interrupted');
check('a click folds the interrupted turn\'s work, and it stays folded when slk draws the session again', !(await turnOpen()) && (await lines()).map((l) => l.kind).join() === 'sp-you,sp-turn', await lines());

// A turn that failed: the failure is said once.
await show('stream-failed');
await folded();
await inPanel();
await shot('1440-failed');
{
  const WORDS = 'Failed after 1 min 2 s: the rate limit was reached';
  // wide is the line's width; said is how many places in view say why the turn failed.
  const wide = () => js(`Math.round(document.querySelector('#session summary.sp-turn').getBoundingClientRect().width * 10) / 10`);
  const said = () => js(`[...document.querySelectorAll('#session .sp-scroll *')].filter((e) => !e.children.length && e.checkVisibility() && e.textContent.includes('the rate limit was reached')).length`);
  const failed = { lines: await lines(), marks: await amber(), chevron: await js(`!!document.querySelector('#session summary.sp-turn > .sp-chev')`), wide: await wide(), said: await said() };
  await openFold('#session details.sp-turnfold');
  const inside = { lines: await lines(), marks: await amber(), wide: await wide(), said: await said() };
  await shot('1440-failed-open');
  check('a turn that failed says so once: the transcript is his prompt and the turn\'s line, which has the failure\'s mark, a triangle and why the turn ended in words ("the rate limit was reached", not claude\'s code for it) in amber, whole in its title. Nothing else in view is amber, and the line counts no failed call: it is the failure\'s amber already',
    failed.lines.map((l) => l.kind).join() === 'sp-you,sp-turn' && failed.chevron && failed.marks.length === 1 && failed.marks[0].says === WORDS && failed.marks[0].title === WORDS && failed.marks[0].triangle && failed.marks[0].amber, failed);
  check('opened, the failed turn\'s work holds the command that failed, a triangle and "failed" in amber: no failure is told by colour alone. Why the turn failed is said once, open as shut, on the line, which keeps its words and its width: the error claude reported says no more than the line does, and is not drawn under it',
    inside.lines.map((l) => l.kind).join() === 'sp-you,sp-turn,sp-text,sp-call' && inside.marks.length === 2 && inside.marks.every((m) => m.triangle && m.amber) && inside.marks[0].says === WORDS && inside.marks[1].says === 'failed' && failed.said === 1 && inside.said === 1 && inside.wide === failed.wide, { failed, inside });
  await page.click('#session details.sp-turnfold > summary');
  await folded();
  const back = { lines: await lines(), wide: await wide(), marks: await amber() };
  await shot('1440-failed-click-shut');
  check('a click on the open failed line folds its work back under it: his prompt and the line, with its words and its width', back.lines.map((l) => l.kind).join() === 'sp-you,sp-turn' && back.wide === failed.wide && back.marks.length === 1 && back.marks[0].says === WORDS, back);
}
// A turn whose end slk never saw (the session's process went in it).
await show('stream-no-end');
await inPanel();
await shot('1440-no-end');
{
  const gone = { lines: await lines(), open: await turnOpen() };
  check('a turn whose end slk never saw has its work folded under a line that says "Worked" and no time, with the count of its failed calls',
    !gone.open && gone.lines.map((l) => l.kind).join() === 'sp-you,sp-turn' && /^Worked ?1 failed$/.test(gone.lines[0 + 1].words), gone);
}

// ---------- the turn's end folds its work, as a motion ----------
// The check stops the fold's motion where it starts (caught) and reads it
// at times of its own (atTime), so what it measures does not hang on how fast
// this machine draws. where is the fold and the reply as they stand now:
// the reply is the transcript's last text (0 where it has none yet),
// last its last element (the line that says what runs now, or the one
// that says what runs in the background, where there is one), bg the
// line that says what runs in the background (0 with none).
const REPLY = `[...document.querySelectorAll('#session .sp-scroll > .sp-text')].at(-1)`;
const WHERE = `(d) => {
  const talk = document.querySelector('#session .sp-scroll'), r1 = (x) => Math.round(x * 10) / 10;
  return { open: d.open, tall: r1(d.getBoundingClientRect().height), reply: r1((${REPLY})?.getBoundingClientRect().top ?? 0), last: r1(talk.lastElementChild.getBoundingClientRect().top), bg: r1(talk.querySelector(':scope > :is(.sp-workfold, p.sp-work)')?.getBoundingClientRect().top ?? 0), fade: Number(getComputedStyle(d.querySelector('.sp-turnwork')).opacity), line: Number(getComputedStyle(d).opacity),
    scroll: r1(talk.scrollTop), fromEnd: r1(talk.scrollHeight - talk.clientHeight - talk.scrollTop), same: d === ${TURN} && d.isConnected };
}`;
const where = () => js(`(${WHERE})(${TURN})`);
const catchFold = () => js(`(() => {
  const d = ${TURN}, w = window.__fold = { el: d, moves: null };
  const tick = () => {
    if (!d.getAnimations().length) return void (d.isConnected && d.open && requestAnimationFrame(tick));
    w.moves = [...d.getAnimations(), ...d.querySelector('.sp-turnwork').getAnimations()];
    for (const a of w.moves) a.pause();
  };
  requestAnimationFrame(tick);
  return true;
})()`);
const caught = async () => {
  if (!(await until(() => js('!!window.__fold.moves'), 1500))) return null;
  return js(`(() => { const e = window.__fold.moves[0].effect, k = e.getKeyframes(); return { ms: e.getTiming().duration, from: parseFloat(k[0].height), to: parseFloat(k.at(-1).height), foot: parseFloat(k.at(-1).marginBottom) || 0, moves: window.__fold.moves.length }; })()`);
};
const atTime = (t) => js(`(async () => {
  for (const a of window.__fold.moves) a.currentTime = ${t};
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  return { t: ${t}, ...(${WHERE})(window.__fold.el) };
})()`);
const TIMES = [0, 45, 90, 135];
// motion is one fold from the frame before the turn's end to its rest:
// where things stood, the motion (how long, the fold's height from and
// to, and what its foot's margin comes to), where they stand at each of
// TIMES and at the motion's last moment (end), and where they rest once
// the motion ran out. With tag it takes a picture before, at each of
// TIMES after the first, and at rest.
const motion = async (end, tag = '') => {
  const before = await where();
  if (tag) await shot(`${tag}-before`);
  await catchFold();
  await end();
  const move = await caught(), steps = [];
  if (move) {
    for (const t of TIMES) {
      steps.push(await atTime(t));
      if (tag && t) await page.shot(`session-stream-${tag}-${t}ms.png`, { fading: true });
    }
  }
  const last = move ? await atTime(move.ms) : null;
  if (move) await js('(window.__fold.moves.forEach((a) => a.finish()), true)');
  const shutNow = await folded();
  await sleep(150);
  if (tag) await shot(`${tag}-rest`);
  return { before, move, steps, end: last, shut: shutNow, rest: await js(`(${WHERE})(window.__fold.el)`) };
};
const near = (a, b) => Math.abs(a - b) <= 0.5;
// watch samples the fold at every frame for ms from now: whether it is
// open, how tall it is, whether a motion runs on it, where the element
// at sel stands in the window, and the transcript's scroll. For a fold
// that must not be a motion, and one that must not happen.
const watch = (sel = REPLY, ms = 700) => js(`(() => {
  const talk = document.querySelector('#session .sp-scroll'), d = ${TURN}, t0 = performance.now(), w = window.__seen = { rows: [], done: false };
  const tick = () => {
    const y = (${sel})?.getBoundingClientRect().top ?? null;
    w.rows.push([Math.round(performance.now() - t0), d.open, Math.round(d.getBoundingClientRect().height * 10) / 10, y === null ? null : Math.round(y * 10) / 10, talk.scrollTop, d.getAnimations().length]);
    if (performance.now() - t0 < ${ms}) requestAnimationFrame(tick);
    else w.done = true;
  };
  tick();
  return true;
})()`);
const watched = async () => {
  await until(() => js('window.__seen.done'), 3000);
  const rows = await js('window.__seen.rows'), ys = rows.map((r) => r[3]);
  return { rows, open: rows.every((r) => r[1]), shut: !rows.at(-1)[1], moves: Math.max(...rows.map((r) => r[5])), heights: [...new Set(rows.map((r) => r[2]))], drift: Math.max(...ys) - Math.min(...ys), scroll: [rows[0][4], rows.at(-1)[4]] };
};
const reduce = (on) => page.cdp('Emulation.setEmulatedMedia', { features: [...(on ? [{ name: 'prefers-reduced-motion', value: 'reduce' }] : []), ...(process.env.PAGE_TEST_THEME ? [{ name: 'prefers-color-scheme', value: process.env.PAGE_TEST_THEME }] : [])] });
const fold = {};
// A transcript shorter than the panel: the one move there is, the reply riding up.
await show(frame(31));
await inPanel();
const fits = await js(`(() => { const t = document.querySelector('#session .sp-scroll'); return t.scrollHeight <= t.clientHeight; })()`);
const liveLine = await js(`(() => { const s = document.querySelector('#session details.sp-turnfold > summary'); return { chevron: !!s.querySelector('.sp-chev'), hand: getComputedStyle(s).cursor }; })()`);
await page.click('#session details.sp-turnfold > summary');
await sleep(200);
liveLine.takesKeys = await js(`document.activeElement === document.querySelector('#session details.sp-turnfold > summary')`);
check('a turn that runs does not fold: its line has no chevron and no hand, and a click on it leaves its work open and the keyboard off the line', !liveLine.chevron && liveLine.hand === 'default' && (await turnOpen()) && !liveLine.takesKeys, liveLine);
fold.short = await motion(() => show(frame(32)), '1440-fold');
{
  const f = fold.short, s0 = f.steps[0];
  check('the turn ends in a transcript shorter than the panel: the draw itself moves nothing, and the same fold then closes as a motion of 150 to 200 ms, its work fading',
    fits && !!f.move && f.move.ms >= 150 && f.move.ms <= 200 && f.move.moves === 2 && s0?.same && s0.open && near(s0.tall, f.before.tall) && near(s0.reply, f.before.reply) && near(f.move.from, f.before.tall) && f.steps.at(-1).fade < s0.fade, f);
  check('through the motion the fold is shorter at each time than the one before, and the reply rides up by just what the fold lost, never down',
    !!f.move && f.steps.every((x, i) => i === 0 || (x.tall < f.steps[i - 1].tall - 1 && near(x.reply - s0.reply, x.tall - s0.tall))), f.steps);
  check('the motion runs out where the fold stands shut, its line alone (18 px): the reply rests where the motion\'s last moment had it, with no step at its end, under the line',
    !!f.move && f.shut && !f.rest.open && f.rest.same && f.move.to === 18 && f.move.foot === 0 && near(f.rest.reply, f.end.reply) && near(f.rest.reply, s0.reply - (f.move.from - f.move.to)) && f.move.from - f.move.to > 20, { move: f.move, end: f.end, rest: f.rest, rode: f.move && f.move.from - f.move.to });
}
// With reduced motion set it happens in one step.
await reduce(true);
await show(frame(31));
{
  const rests = await js(`(() => {
    const p = document.getElementById('session'), arc = p.querySelector('.sp-scroll .spin'), chev = p.querySelector('.sp-scroll .sp-chev');
    return { arc: !!arc && getComputedStyle(arc).animationName, chevron: !!chev && getComputedStyle(chev).transitionDuration, moving: p.getAnimations({ subtree: true }).length };
  })()`);
  check('with reduced motion set nothing in the panel moves by itself: the arc on the line that runs now stands still, as the sidebar\'s does, and a chevron turns in one step', rests.arc === 'none' && rests.chevron === '0s' && rests.moving === 0, rests);
}
await shot('1440-reduced-before');
await watch();
await show(frame(32));
fold.still = await watched();
await shot('1440-reduced-after');
await reduce(false);
check('with reduced motion set the work folds in one step: no motion runs, and the fold is open at one height and then shut at the other',
  fold.still.shut && fold.still.moves === 0 && fold.still.heights.length === 2 && fold.still.heights[0] > fold.still.heights[1] + 20, fold.still);

// ---------- a line that takes no press is no Tab stop ----------
// tabStops walks Tab from the panel's head through the transcript: what
// each stop is, until the keyboard leaves the transcript (left: where
// to), and whether the turn's line is in the tab order as the page has
// it (tabIndex).
const tabStops = async () => {
  await page.asReader(`(document.querySelector('#session .sp-head [data-action="panel"]').focus(), true)`);
  const stops = [];
  let left = '';
  for (let i = 0; i < 16 && !left; i++) {
    await page.key('Tab');
    const on = await js(`(() => {
      const e = document.activeElement, name = e.tagName.toLowerCase() + (e.className ? '.' + String(e.className).split(' ')[0] : '');
      return [!!e.closest('#session .sp-scroll'), e.matches('summary.sp-turn') ? 'turn: ' + e.textContent : e.matches('summary') ? 'row' : name];
    })()`);
    if (on[0]) stops.push(on[1]);
    else left = on[1];
  }
  const tabIndex = await js(`${TURN}.firstElementChild.tabIndex`);
  await page.asReader('(document.activeElement?.blur?.(), true)');
  return { stops, left, tabIndex };
};
await show(frame(31));
await inPanel();
const liveStops = await tabStops();
await show(frame(32));
await folded();
await sleep(150);
const endedStops = await tabStops();
await inPanel();
check('Tab through the transcript stops on no line that takes no press: while the turn runs it stops on the rows of its work and not on "Working for 12 s"; once the turn ended its line opens, and Tab stops on it',
  liveStops.tabIndex === -1 && liveStops.stops.includes('row') && !liveStops.stops.some((s) => s.startsWith('turn')) && endedStops.tabIndex === 0 && endedStops.stops.some((s) => s.startsWith('turn: Worked for 12 s')), { liveStops, endedStops });

// ---------- the fold waits while he reads the work ----------
// kept is whether the lines of before kept their place and height in after.
const keptPlace = (before, after) => before.length > 0 && before.every((l, k) => after[k] && after[k].top === l.top && after[k].height === l.height);
// A line of the work he opened: nothing he opened closes under him.
await show(frame(31));
await inPanel();
await openFold('#session .sp-turnwork > details.sp-call');
const reading = await lines();
await watch();
await show(frame(32));
const stayed = await watched();
const held = { open: await turnOpen(), lines: await lines() };
await shot('1440-waits-line-open');
await page.click('#session .sp-turnwork > details.sp-call > summary'); // he shuts the line: the keyboard is on it still
await sleep(300);
const onIt = { open: await turnOpen(), focus: await js(`!!document.activeElement?.closest('#session .sp-turnwork')`), line: await js(`document.querySelector('#session .sp-turnwork > details.sp-call').open`) };
await shot('1440-waits-keyboard');
await page.asReader('(document.activeElement.blur(), true)');
const left = await folded();
check('he has a line of the work open when the turn ends: the work stays open, with no motion, and no line of it moves. He shuts the line, the keyboard still on it: it stays. The keyboard leaves the work: it folds',
  stayed.open && stayed.moves === 0 && held.open && held.lines.length === reading.length - 1 && keptPlace(reading.slice(0, -1), held.lines) && onIt.open && onIt.focus && !onIt.line && left && (await lines()).map((l) => l.kind).join() === 'sp-you,sp-turn,sp-text',
  { stayed, held, onIt, left, reading });
// The keyboard on the line of a fold that closes. He shuts the line he
// had open, the keyboard still on it, so the fold waits; Shift+Tab then
// puts the keyboard on the turn's line, out of the work, and the fold
// closes with the ring on its line. ring is the line's ring at 90 ms of
// that motion: whether the keyboard is on the line, how far the ring
// stands out of the line's box, each box round the line that cuts what
// is outside it and does not hold the ring whole, and whether the box
// of the work cuts what is under its foot (the fold closes over it).
await show(frame(31));
await inPanel();
await openFold('#session .sp-turnwork > details.sp-call');
await show(frame(32));
await sleep(450); // as openFold waits before its click: a press right after this draw was refused once ("The page moved") on a busy machine
await page.click('#session .sp-turnwork > details.sp-call > summary');
await sleep(300);
await catchFold();
// Shift+Tab from the line he shut, back over the rows above it in the work.
for (let i = 0; i < 12 && !(await js(`document.activeElement === ${TURN}.firstElementChild`)); i++) await page.key('Tab', { shift: true });
{
  const move = await caught();
  if (move) await atTime(90);
  const ring = await js(`(() => {
    const s = ${TURN}.firstElementChild, c = getComputedStyle(s), out = parseFloat(c.outlineWidth) + parseFloat(c.outlineOffset), r = s.getBoundingClientRect(), cuts = [];
    const insetOf = (e) => getComputedStyle(e).clipPath.match(/^inset\\(([^)]*)\\)$/)?.[1].split(' ').map(parseFloat);
    for (let e = s.parentElement; !e.matches('.sp-scroll'); e = e.parentElement) {
      const ce = getComputedStyle(e), b = e.getBoundingClientRect(), inset = insetOf(e), [top, side = top, bottom = top, left = side] = inset ?? [];
      if (ce.overflowY !== 'visible' && (r.top - out < b.top || r.bottom + out > b.bottom)) cuts.push(e.className + ': overflow-y ' + ce.overflowY);
      if (ce.clipPath !== 'none' && (!inset || r.top - out < b.top + top || r.bottom + out > b.bottom - bottom || r.left - out < b.left + left || r.right + out > b.right - side)) cuts.push(e.className + ': clip-path ' + ce.clipPath);
    }
    return { on: document.activeElement === s && s.matches(':focus-visible'), ring: c.outlineStyle + ' ' + c.outlineWidth, out, cuts, foot: getComputedStyle(${TURN}.lastElementChild).overflowY === 'clip', at: [r.left, r.top, r.width, r.height] };
  })()`);
  if (move) {
    await page.shot('session-stream-1440-fold-ring-90ms.png', { fading: true });
    // The line and its ring, four times as large.
    const [x, y, w, h] = ring.at;
    fs.writeFileSync(path.join(shots, 'session-stream-1440-fold-ring-90ms-large.png'), Buffer.from((await page.cdp('Page.captureScreenshot', { format: 'png', clip: { x: x - 12, y: y - 12, width: w + 24, height: h + 24, scale: 4 } })).data, 'base64'));
    await js('(window.__fold.moves.forEach((a) => a.finish()), true)');
  }
  await page.asReader('(document.activeElement?.blur?.(), true)');
  const shutRing = await folded();
  check('the keyboard on the line of a fold that closes: the fold closes as a motion, the box of its work cutting what is under its foot, and the line\'s ring (2 px, 1 px out of the line\'s box) is whole through it, cut by no box round the line',
    !!move && ring.on && ring.ring === 'solid 2px' && ring.out === 3 && ring.cuts.length === 0 && ring.foot && shutRing, { move, ring, shutRing });
  await inPanel();
}
// A selection in the work.
await show(frame(31));
await inPanel();
await page.asReader(`(getSelection().selectAllChildren(document.querySelector('#session .sp-turnwork .sp-text p')), true)`);
await show(frame(32));
await sleep(300);
const picked = { open: await turnOpen(), says: await js('getSelection().toString()') };
await shot('1440-waits-selection');
await page.asReader('(getSelection().removeAllRanges(), true)');
const dropped = await folded();
check('he has words of the work selected when the turn ends: the work stays open and the words stay selected; the selection gone, it folds', picked.open && picked.says === 'Looking at the cache first.' && dropped, { picked, dropped });
// His next message folds it, read or not; a fold he opened himself stays open.
await show(frame(31));
await inPanel();
await openFold('#session .sp-turnwork > details.sp-call');
await show(frame(32));
await page.asReader('(document.activeElement.blur(), true)'); // the keyboard is out of the work when he sends: the line he opened holds it open
await sleep(300);
const before2 = await turnOpen();
await show('stream-sent');
const first = () => js(`document.querySelector('#session details.sp-turnfold').open`);
const sentFolded = await until(async () => !(await first()), 1500);
const after2 = { first: await first(), last: await turnOpen(), folds: await js(`document.querySelectorAll('#session details.sp-turnfold').length`) };
await openFold('#session details.sp-turnfold');
const mine = await first();
await show(frame(32));
await sleep(300);
const his = await first();
await show('stream-sent');
await sleep(300);
check('his next message begins a turn: the work he was reading folds, and the new turn\'s is open. A fold he opened himself stays open as slk draws the session again',
  before2 && sentFolded && !after2.first && after2.last && after2.folds === 2 && mine && his && (await first()), { before2, sentFolded, after2, mine, his });
await page.click('#session details.sp-turnfold > summary');
await sleep(200);
await shut();

// ---------- a transcript taller than the panel ----------
const STEPS = Array.from({ length: 40 }, (_, i) => `<p>Step ${i + 1} of the release, as the build log on staging has it.</p>`).join('');
// The frame n of the turn under an earlier exchange taller than the
// panel, and the frame n with a reply that tall.
// earlier is a session under an earlier exchange taller than the panel,
// and long the session with forty lines put into its reply before from.
const earlier = (name) => fx(name, 'session').replace('<div class="sp-you">', `<div class="sp-you"><p>What does the release need?</p></div><div class="sp-text">${STEPS}</div><div class="sp-you">`);
const long = (name, from) => {
  const html = fx(name, 'session'), i = html.lastIndexOf(from);
  return html.slice(0, i) + STEPS + html.slice(i);
};
const underEarlier = (n) => earlier(frame(n));
const longReply = (n) => long(frame(n), '<p>Pushed.');
const STEP = (n) => `[...document.querySelectorAll('#session .sp-scroll > .sp-text p')].find((p) => p.textContent.startsWith('Step ${n} of'))`;
const scrolled = (expr, then = 'true') => page.asReader(`(() => { const t = document.querySelector('#session .sp-scroll'); ${expr}; return ${then}; })()`);
// At its end: the reply stays where it stood, and what is above comes
// down. Through the motion the transcript's scroll is whole pixels where
// the fold's height is not: the reply is within a pixel of its place
// then. At rest it is where the end's own rule puts it: up to 4 px
// short of the end, where that leaves the line at the view's top whole
// (session.js, trimTop).
await show(frame(31), underEarlier(31));
await inPanel();
await toEnd();
await sleep(200);
fold.tall = await motion(() => show(frame(32), underEarlier(32)));
{
  const f = fold.tall, stays = [...f.steps, f.rest].map((x) => x.reply - f.before.reply);
  check('the turn ends in a transcript taller than the panel, with him at its end: the work folds as a motion above the reply, and the reply stays where it stood, at the draw, at each time of the motion and at rest, the transcript at its end still',
    f.before.fromEnd <= 1 && f.before.scroll > 200 && !!f.move && f.steps.every((x, i) => i === 0 || x.tall < f.steps[i - 1].tall - 1) && f.shut && stays.every((y) => Math.abs(y) <= 1) && f.steps.every((x) => x.fromEnd <= 1) && near(f.rest.reply - f.before.reply, f.rest.fromEnd - f.before.fromEnd) && f.rest.fromEnd <= 4 && f.rest.scroll < f.before.scroll - 20,
    { stays, before: f.before, move: f.move, steps: f.steps, rest: f.rest });
}
// Scrolled up with the work in his view: nothing moves, and it folds when
// he is back at the end.
await show(frame(31), longReply(31));
await inPanel();
await scrolled('t.scrollTop = 0');
await sleep(200);
const upBefore = await lines();
await watch(`document.querySelector('#session .sp-scroll .sp-you')`);
await show(frame(32), longReply(32));
fold.inView = await watched();
const upHeld = await lines();
const LAST = `(${REPLY}).lastElementChild.getBoundingClientRect().top`;
const backAt = await scrolled('t.scrollTop = t.scrollHeight', LAST); // where his scroll put it, before the page saw the scroll
const upLeft = await folded();
await sleep(150);
const back = { was: backAt, is: await js(LAST), fromEnd: (await where()).fromEnd };
check('he has scrolled up and the work is in his view when the turn ends: the work stays open, with no motion, and no line moves. Back at the transcript\'s end, the work now above his view, it folds, and the reply\'s last line stays where his scroll put it',
  fold.inView.open && fold.inView.moves === 0 && fold.inView.drift <= 0.5 && fold.inView.scroll.join() === '0,0' && upHeld.length === upBefore.length - 1 && keptPlace(upBefore.slice(0, -1), upHeld) && upLeft && near(back.was, back.is) && back.fromEnd <= 1,
  { inView: fold.inView, upLeft, back, upBefore, upHeld });
// Scrolled up with the work above his view: one step, and the line at the
// top of his view stays.
await show(frame(31), longReply(31));
await inPanel();
await scrolled(`t.scrollTop += (${STEP(6)}).getBoundingClientRect().top - t.getBoundingClientRect().top`);
await sleep(200);
const above = await js(`(() => { const t = document.querySelector('#session .sp-scroll'), w = document.querySelector('#session .sp-turnwork'); return { work: w.getBoundingClientRect().bottom - t.getBoundingClientRect().top, fromEnd: t.scrollHeight - t.clientHeight - t.scrollTop }; })()`);
await watch(STEP(6));
await show(frame(32), longReply(32));
fold.above = await watched();
check('he has scrolled up and the work is above his view when the turn ends: it folds in one step, with no motion, and the line at the top of his view stays where it is in every frame, the transcript scrolled by what the fold took',
  above.work <= 0 && above.fromEnd > 40 && fold.above.shut && fold.above.moves === 0 && fold.above.heights.length === 2 && fold.above.drift <= 0.5 && fold.above.scroll[0] - fold.above.scroll[1] > 40, { above, fold: fold.above });
await scrolled('t.scrollTop = t.scrollHeight');

// ---------- taller than the panel before the fold, shorter after ----------
// Measured, with no rule of its own. The window is as tall as leaves the
// running turn's transcript 80 px taller than the panel shows.
{
  await show(frame(31));
  await inPanel();
  const room = await js(`(() => { const t = document.querySelector('#session .sp-scroll'), c = getComputedStyle(t); return Math.round(t.clientHeight - (t.lastElementChild.getBoundingClientRect().bottom - t.firstElementChild.getBoundingClientRect().top) - parseFloat(c.paddingTop) - parseFloat(c.paddingBottom)); })()`);
  await sized(1440, 900 - room - 80);
  const over = () => js(`(() => { const t = document.querySelector('#session .sp-scroll'); return t.scrollHeight - t.clientHeight; })()`);
  const was = await over();
  fold.tallToShort = await motion(() => show(frame(32)), '1440-tall-to-short');
  const f = fold.tallToShort, is = await over(), rode = f.before.reply - f.rest.reply, lost = f.move ? f.move.from - f.move.to : 0;
  f.over = [was, is];
  check('measured, with no rule of its own: the turn ends at the end of a transcript taller than the panel, which is shorter than the panel once the work is folded. The reply stays where it stood for as long as what is left is taller than the panel, then rides up, never down, and rests where the motion\'s last moment had it: it has ridden less than the fold lost',
    was > 40 && is <= 0 && !!f.move && f.before.fromEnd <= 4 && [...f.steps, f.end].every((x, i, all) => i === 0 || x.reply <= all[i - 1].reply + 0.5) && Math.abs(f.steps[0].reply - f.before.reply) <= 1 && f.shut && near(f.rest.reply, f.end.reply) && rode > 20 && rode < lost - 20,
    { over: f.over, rode, lost, before: f.before, move: f.move, steps: f.steps, end: f.end, rest: f.rest });
  await sized(1440);
}

// ---------- a turn that left work running in the background ----------
// The line that says what runs in the background is outside the fold,
// under the reply, and the line that says what runs now is under it: the
// draw that ends the turn takes away the transcript's last line, and the
// background line stays where it stood.
const BG = (n) => `stream-background-${n}`;
const kinds = async () => (await lines()).map((l) => l.kind).join();
await show(BG(29));
await inPanel();
const bgRuns = await kinds();
fold.background = await motion(() => show(BG(30)), '1440-background');
{
  const f = fold.background, all = [f.before, ...f.steps, f.end, f.rest], gap = all.map((x) => Math.round((x.bg - x.reply) * 10) / 10);
  f.drawStep = Math.round((f.before.bg - f.steps[0]?.bg) * 10) / 10;
  check('a turn that left work running in the background has its line under his message and folds as any does: its work folds under "Worked for 12 s", and the reply and the line that says what runs in the background stand under it, outside the fold',
    bgRuns.startsWith('sp-you,sp-turn,') && bgRuns.endsWith(',sp-text,sp-workfold,sp-working') && (await kinds()) === 'sp-you,sp-turn,sp-text,sp-workfold' && (await lines())[1].words === 'Worked for 12 s' && f.shut, { bgRuns, is: await lines() });
  check('the draw that ends that turn moves the line of the background work by nothing (0 px): the line that said what ran stood under it, and its room is the transcript\'s end from then. Through the fold the reply rides up by what the fold lost and the line of the background work rides with it, at one distance from the reply before the turn\'s end, at each time, at the motion\'s last moment and at rest',
    !!f.move && f.move.to === 18 && f.before.bg > f.before.reply && gap.every((g) => near(g, gap[0])) && f.steps.every((x, i) => i === 0 || x.tall < f.steps[i - 1].tall - 1) && near(f.rest.reply, f.end.reply) && near(f.steps[0].reply, f.before.reply) && f.drawStep === 0, { gap, drawStep: f.drawStep, move: f.move, before: f.before, steps: f.steps, rest: f.rest });
}
// At the end of a transcript taller than the panel: both stay.
await show(BG(29), earlier(BG(29)));
await inPanel();
await toEnd();
await sleep(200);
fold.backgroundTall = await motion(() => show(BG(30), earlier(BG(30))), '1440-background-tall');
{
  const f = fold.backgroundTall, all = [...f.steps, f.end, f.rest];
  check('at the end of a transcript taller than the panel the reply and the line of the background work both stay where they stood before the turn\'s end: at the draw, at each time of the fold and at rest',
    f.before.fromEnd <= 4 && f.before.scroll > 200 && !!f.move && f.shut && f.before.bg > f.before.reply && all.every((x) => Math.abs(x.reply - f.before.reply) <= 1 && Math.abs(x.bg - f.before.bg) <= 1) && f.rest.fromEnd <= 4, { before: f.before, move: f.move, steps: f.steps, rest: f.rest });
}
// Scrolled up with the work above his view: one step, and no drift.
await show(BG(29), long(BG(29), '<p>They run in the background now.'));
await inPanel();
await scrolled(`t.scrollTop += (${STEP(6)}).getBoundingClientRect().top - t.getBoundingClientRect().top`);
await sleep(200);
await watch(STEP(6));
await show(BG(30), long(BG(30), '<p>They run in the background now.'));
fold.backgroundAbove = await watched();
check('scrolled up with that turn\'s work above his view when it ends: it folds in one step, with no motion, and the line at the top of his view stays where it is in every frame (0 px)',
  fold.backgroundAbove.shut && fold.backgroundAbove.moves === 0 && fold.backgroundAbove.drift <= 0.5 && fold.backgroundAbove.scroll[0] - fold.backgroundAbove.scroll[1] > 40, fold.backgroundAbove);
await scrolled('t.scrollTop = t.scrollHeight');

// ---------- his message in the middle of a turn ends a stretch and starts one ----------
// The fold of the stretch his message ends is measured as the turn's end
// is: by the line that says what runs now, the transcript's last, which
// his message and its line stand over.
await show(frame(20));
await inPanel();
await page.mouse(5, 5, false);
// The fold that closes is the first of two now (motion's shut is of the newest).
const firstIsShut = () => js(`document.querySelector('#session details.sp-turnfold').open === false`);
fold.sent = await motion(() => show('stream-queued-thinking'), '1440-sent-fold');
const firstShut = fold.sent.shut = await firstIsShut();
const sentNow = await lines();
{
  const f = fold.sent, s0 = f.steps[0];
  f.drawStep = s0 ? Math.round((s0.last - f.before.last) * 10) / 10 : 0;
  check('his message in the middle of a turn, in a transcript shorter than the panel: slk draws it under the work with its line under it, so the line that says what runs now stands lower by their room, as it does under any new line; the work above then folds as a stretch that ended does, and his message and what stands under it ride up by just what the fold lost, never down, to rest where the motion\'s last moment had them',
    !!f.move && f.move.to === 18 && f.move.foot === 0 && f.drawStep > 40 && f.steps.every((x, i) => i === 0 || (x.tall < f.steps[i - 1].tall - 1 && near(x.last - s0.last, x.tall - s0.tall))) && firstShut && near(f.rest.last, f.end.last) && near(f.rest.last, s0.last - (f.move.from - f.move.to)),
    { drawStep: f.drawStep, before: f.before, move: f.move, steps: f.steps, end: f.end, rest: f.rest });
}
// At the end of a transcript taller than the panel: the transcript keeps
// its end, and what is above comes down.
await show(frame(20), earlier(frame(20)));
await inPanel();
await toEnd();
await sleep(200);
fold.sentTall = await motion(() => show('stream-queued-thinking', earlier('stream-queued-thinking')), '1440-sent-tall');
fold.sentTall.shut = await firstIsShut();
{
  const f = fold.sentTall, s0 = f.steps[0], all = [...f.steps, f.end];
  check('at the end of a transcript taller than the panel his message in the middle of a turn leaves the transcript at its end: the line that says what runs now is where it stood at the draw (the end\'s own rule: within 4 px), stays there at each time of the fold above it (1 px) and at rest, and what is above comes down',
    f.before.fromEnd <= 4 && f.before.scroll > 200 && !!f.move && f.shut && Math.abs(s0.last - f.before.last) <= 4 && all.every((x) => Math.abs(x.last - s0.last) <= 1 && x.fromEnd <= 1) && Math.abs(f.rest.last - f.before.last) <= 4 && f.rest.fromEnd <= 4,
    { before: f.before, move: f.move, steps: f.steps, end: f.end, rest: f.rest });
}
await show(frame(20));
await inPanel();
await show('stream-queued-thinking');
await folded();
await sleep(150);
await show('stream-sent-in-turn-27');
const sentRuns = await lines();
await shot('1440-sent-in-turn-running');
await show('stream-sent-in-turn');
const sentShut = await folded();
await sleep(150);
const sentEnded = await lines();
await shot('1440-sent-in-turn');
{
  const of = (ls) => ls.map((l) => l.kind).join(), says = (ls) => ls.filter((l) => l.kind === 'sp-turn').map((l) => l.words);
  check('his message while the turn runs ends the stretch above it and starts one: the work so far folds under "Worked for 8 s" with its failed call counted, under his first message, and under his new message a line counts the stretch that runs from it',
    firstShut && of(sentNow) === 'sp-you,sp-turn,sp-you,sp-turn,sp-working' && /^Worked for 8 s ?1 failed$/.test(says(sentNow)[0]) && says(sentNow)[1] === 'Working for 0 s', sentNow);
  check('the turn goes on under his new message: its lines come under that message\'s line, and the first message\'s line and place do not change',
    of(sentRuns) === 'sp-you,sp-turn,sp-you,sp-turn,sp-call,sp-text,sp-call,sp-wants' && says(sentRuns)[0] === says(sentNow)[0] && says(sentRuns)[1] === 'Working for 3 s' && keptPlace(sentNow.slice(0, 4), sentRuns), sentRuns);
  check('the turn ends: the second stretch folds under its own line, "Worked for 5 s", and the transcript reads as his message, one line, his next message, one line, and the reply: each of his messages has one line directly under it',
    sentShut && of(sentEnded) === 'sp-you,sp-turn,sp-you,sp-turn,sp-text' && says(sentEnded)[0] === says(sentNow)[0] && says(sentEnded)[1] === 'Worked for 5 s' && sentEnded[4].words.startsWith('Pushed.') && keptPlace(sentNow.slice(0, 4), sentEnded), sentEnded);
}

// ---------- a line with nothing under it goes when its stretch ends ----------
// His question, and a reply that needed no work: the line counts under
// his message while the reply comes, and folds away at the turn's end.
const GONE_SAYS = 'sp-you,sp-turn,sp-text,sp-you,sp-text,sp-text,sp-text';
await show('stream-reply-1');
await inPanel();
const reply1 = await lines();
await show('stream-reply-coming');
const reply3 = await lines();
check('a stretch with no work has its line under his message from the first moment, "Working for 4 s" with no chevron, and the reply comes under it paragraph by paragraph, moving nothing above',
  reply1.map((l) => l.kind).join() === 'sp-you,sp-turn,sp-text,sp-you,sp-turn,sp-text,sp-working' && reply1[4].words === 'Working for 4 s' && reply3.map((l) => l.kind).join() === 'sp-you,sp-turn,sp-text,sp-you,sp-turn,sp-text,sp-text,sp-text,sp-working' && keptPlace(reply1.slice(0, 6), reply3)
  && !(await js(`!!(${TURN}).querySelector('summary .sp-chev')`)), { reply1, reply3 });
fold.gone = await motion(() => show('stream-reply'), '1440-reply');
{
  const f = fold.gone, s0 = f.steps[0], room = f.move ? f.move.from - f.move.to - f.move.foot : 0;
  check('the turn ends in a transcript shorter than the panel: the line with nothing under it folds away by the fold\'s own motion, 150 to 200 ms, the line fading as the fold closes from 18 px to nothing; the draw itself moves nothing',
    !!f.move && f.move.ms >= 150 && f.move.ms <= 200 && f.move.from === 18 && f.move.to === 1 && s0?.same && s0.open && near(s0.reply, f.before.reply) && f.steps.at(-1).line < s0.line && f.steps.every((x, i) => i === 0 || x.tall < f.steps[i - 1].tall), f);
  check('the reply rides up by the line\'s room, 26 px (the line\'s 18 px and the 8 px that stood between it and the reply), a little at each time and never down, and rests where the motion\'s last moment had it, with no step at its end; the transcript then reads as his message, the earlier turn\'s line and reply, his question and the reply',
    !!f.move && room === 26 && f.steps.every((x, i) => i === 0 || x.reply < f.steps[i - 1].reply) && near(f.end.reply, s0.reply - 26) && near(f.rest.reply, f.end.reply) && f.shut && f.rest.tall === 0 && (await kinds()) === GONE_SAYS, { room, move: f.move, steps: f.steps, end: f.end, rest: f.rest, is: await lines() });
}
// At the end of a transcript taller than the panel: the reply stays.
await show('stream-reply-coming', earlier('stream-reply-coming'));
await inPanel();
await toEnd();
await sleep(200);
fold.goneTall = await motion(() => show('stream-reply', earlier('stream-reply')));
{
  const f = fold.goneTall, stays = [...f.steps, f.end, f.rest].map((x) => x.reply - f.before.reply);
  check('at the end of a transcript taller than the panel the line with nothing under it folds away above the reply, and the reply stays where it stood, at the draw, at each time of the motion and at rest, the transcript at its end still',
    f.before.fromEnd <= 4 && f.before.scroll > 200 && !!f.move && f.shut && stays.every((y) => Math.abs(y) <= 1) && f.rest.fromEnd <= 4 && f.rest.scroll < f.before.scroll - 20, { stays, before: f.before, move: f.move, steps: f.steps, rest: f.rest });
}
// Scrolled up with the line in his view: it waits, as the fold does.
const ANSWER = '<p>Two things to know before the release:';
await show('stream-reply-coming', long('stream-reply-coming', ANSWER));
await inPanel();
await scrolled('t.scrollTop = 0');
await sleep(200);
const goneUp = await lines();
await watch(`document.querySelector('#session .sp-scroll .sp-you')`);
await show('stream-reply', long('stream-reply', ANSWER));
fold.goneInView = await watched();
const goneHeld = await lines();
await shot('1440-reply-waits');
const goneBackAt = await scrolled('t.scrollTop = t.scrollHeight', LAST);
const goneLeft = await folded();
await sleep(150);
const goneBack = { was: goneBackAt, is: await js(LAST), says: await kinds() };
check('he has scrolled up and the line is in his view when the turn ends: it stays, saying "Worked for 4 s", with no motion, and no line moves. Back at the transcript\'s end, the line now above his view, it goes, and the reply\'s last line stays where his scroll put it',
  fold.goneInView.open && fold.goneInView.moves === 0 && fold.goneInView.drift <= 0.5 && fold.goneInView.scroll.join() === '0,0' && goneHeld.length === goneUp.length - 1 && keptPlace(goneUp.slice(0, -1), goneHeld) && goneHeld[4].words === 'Worked for 4 s'
  && goneLeft && near(goneBack.was, goneBack.is) && goneBack.says === GONE_SAYS, { inView: fold.goneInView, goneLeft, goneBack, goneUp, goneHeld });
// Scrolled up with the line above his view: one step, and no drift.
await show('stream-reply-coming', long('stream-reply-coming', ANSWER));
await inPanel();
await scrolled(`t.scrollTop += (${STEP(6)}).getBoundingClientRect().top - t.getBoundingClientRect().top`);
await sleep(200);
await watch(STEP(6));
await show('stream-reply', long('stream-reply', ANSWER));
fold.goneAbove = await watched();
check('scrolled up with the line above his view when the turn ends: it goes in one step, with no motion, and the line at the top of his view stays where it is in every frame (0 px), the transcript scrolled by the 26 px the line took',
  fold.goneAbove.shut && fold.goneAbove.moves === 0 && fold.goneAbove.drift <= 0.5 && fold.goneAbove.scroll[0] - fold.goneAbove.scroll[1] === 26, fold.goneAbove);
await scrolled('t.scrollTop = t.scrollHeight');
// With reduced motion set: one step.
await reduce(true);
await show('stream-reply-coming');
await inPanel();
await watch();
await show('stream-reply');
fold.goneStill = await watched();
await reduce(false);
check('with reduced motion set the line with nothing under it goes in one step: no motion runs, and the reply is at one place and then 26 px higher',
  fold.goneStill.shut && fold.goneStill.moves === 0 && fold.goneStill.heights.join() === '18,0' && near(fold.goneStill.drift, 26), fold.goneStill);
fold.rooms = rooms;
fs.writeFileSync(path.join(shots, 'session-stream-fold.json'), JSON.stringify(fold));

// ---------- the button to the transcript's end ----------
// The thread's own (toend.js): it says how many lines came in or changed
// below since he left the end, and a press on it, or G, goes there.
// pill is the panel's button: whether it shows, its words, whether G's
// cap shows, how far it stands over what the dock holds, how far its
// middle is from the dock's, and how far the transcript is from its end.
const PILL = '#session .sp-dock > .to-end';
const pill = () => js(`(() => {
  const at = document.querySelector('${PILL}'), b = at?.firstElementChild, t = document.querySelector('#session .sp-scroll');
  if (!b) return null;
  const r = b.getBoundingClientRect(), under = [...at.parentElement.children].find((e) => e !== at && e.getBoundingClientRect().height > 0).getBoundingClientRect();
  return { shows: !at.hidden && r.height > 0, says: b.querySelector('span').textContent, cap: !b.querySelector('kbd').hidden, over: Math.round((under.top - r.bottom) * 10) / 10,
    mid: Math.round(((r.left + r.right) / 2 - (under.left + under.right) / 2) * 10) / 10, fromEnd: t.scrollHeight - t.clientHeight - t.scrollTop, scroll: t.scrollTop };
})()`);
// fade is how the transcript fades out under the button: whether it has
// a mask, how far up from its foot the mask leaves nothing of it (clear),
// how far above that it is whole again (whole), how far the button's top
// edge stands over its foot (top), and the transcript's height.
const fade = () => js(`(() => {
  const t = document.querySelector('#session .sp-scroll'), mask = getComputedStyle(t).maskImage, b = document.querySelector('${PILL} > button').getBoundingClientRect();
  const stops = [...mask.matchAll(/calc\\(100% - ([\\d.]+)px\\)/g)].map((m) => Number(m[1]));
  return { on: mask !== 'none', clear: /rgba\\(0, 0, 0, 0\\) calc\\(100% - [\\d.]+px\\)\\)$/.test(mask) ? stops.at(-1) : 0, whole: stops[0] ?? 0, top: Math.round((t.getBoundingClientRect().bottom - b.top) * 10) / 10, tall: t.clientHeight };
})()`);
// clearOf says the fade f keeps the transcript clear of the button: none
// of it shows from the button's top edge down, with 2 to 4 px of air
// over the button, and it fades over the 16 px above that.
const clearOf = (f) => f.on && f.clear - f.top >= 2 && f.clear - f.top <= 4 && f.whole - f.clear === 16;
// drawn is how each of the two buttons, the panel's and the thread's, is
// made and set: what it holds, and the styles that draw it.
const drawn = () => js(`['${PILL} > button', '.colbody:has(#thread) .dock .to-end > button'].map((sel) => {
  const b = document.querySelector(sel);
  if (!b) return null;
  const c = getComputedStyle(b);
  return [b.innerHTML.replace(/<span>[^<]*<\\/span>/, '<span></span>').replace(' hidden=""', ''), ...['height', 'borderRadius', 'font', 'color', 'backgroundColor', 'border', 'boxShadow', 'gap'].map((k) => c[k])].join(' | ');
})`);
// news is how many lines of the frame b are not lines of the frame a,
// counted from what the frames measured: its texts, calls, rows and
// answers, not his message, the turn's line or the line that says what
// runs now.
const news = (a, b) => {
  const had = frames[a - 4].lines.map((l) => `${l.kind} ${l.words}`);
  return frames[b - 4].lines.filter((l) => !['sp-you', 'sp-turn', 'sp-working', 'sp-wants'].includes(l.kind)).filter((l) => { const i = had.indexOf(`${l.kind} ${l.words}`); if (i >= 0) had.splice(i, 1); return i < 0; }).length;
};
const LASTROW = `[...document.querySelectorAll('#session .sp-turnwork > details.sp-group')].at(-1)`;
const VET = `[...document.querySelectorAll('#session .sp-scroll .sp-text')].find((e) => e.textContent.startsWith('One vet line'))`;
await show(frame(18), underEarlier(18));
await inPanel();
await toEnd();
await sleep(200);
await show(frame(20), underEarlier(20));
const atEnd = await pill();
check('the transcript at its end follows the lines as they come, and no button shows', atEnd && !atEnd.shows && atEnd.fromEnd <= 4 && atEnd.scroll > 200, atEnd);
await scrolled('t.scrollTop = 0');
await sleep(200);
const upQuiet = await pill();
await show(frame(22), underEarlier(22));
const upNow = await pill();
const upFade = await fade();
check('he scrolls up and nothing comes in: no button. Only the line that says what runs now changes ("Thinking" to "Using …"): no button still, that line is no news',
  !upQuiet.shows && upQuiet.scroll === 0 && !upNow.shows && upNow.scroll === 0 && news(20, 22) === 0, { upQuiet, upNow });
const upLines = await lines();
await show(frame(28), underEarlier(28));
const came = { pill: await pill(), lines: await lines(), drawn: await drawn(), want: news(20, 28), fade: await fade() };
check(`lines come in below while he reads above: the button shows over the box, "${came.want} new lines" for the lines that came or changed (the tasks row, the row of calls, a text, his answer), with G's cap while the keys are in the panel; it stands 8 px over the box, on its middle, and nothing he reads moved`,
  came.want === 4 && came.pill.shows && came.pill.says === '4 new lines' && came.pill.cap && came.pill.over === 8 && Math.abs(came.pill.mid) <= 0.5 && came.pill.scroll === 0 && keptPlace(upLines.slice(0, 3), came.lines), came);
check('it is the thread\'s button: made of the same parts and drawn by the same styles', !!came.drawn[0] && came.drawn[0] === came.drawn[1], came.drawn);
check('while the button shows the transcript fades out to the panel\'s ground above it, so no line shows beside or behind the button: nothing of the transcript from 2 to 4 px over the button\'s top edge down, and a fade over the 16 px above that. With no button there is no fade, and the fade moves nothing: the transcript has the same height and scroll, and its lines their places',
  !upFade.on && clearOf(came.fade) && came.fade.tall === upFade.tall && came.pill.scroll === 0 && keptPlace(upLines.slice(0, 3), came.lines), { upFade, fade: came.fade });
{
  // It is a thing raised over the page: it has to read as a solid thing.
  const solid = await js(`(() => {
    const b = document.querySelector('${PILL} > button'), c = getComputedStyle(b), r = b.getBoundingClientRect(), ground = (${INK})('--ground');
    const alpha = (v) => { const m = v.match(/rgba?\\(([^)]*)\\)/)?.[1].split(/[ ,/]+/) ?? []; return m.length > 3 ? Number(m[3]) : 1; };
    return { ground: c.backgroundColor, edge: c.borderTopColor, width: c.borderTopWidth, page: ground, opaque: alpha(c.backgroundColor) === 1 && alpha(c.borderTopColor) === 1, top: document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2)?.closest('button') === b };
  })()`);
  check('the button is a solid thing: its ground has no see-through and is not the page\'s ground, and it has a 1 px edge that is neither',
    solid.opaque && solid.width === '1px' && solid.ground !== solid.page && solid.edge !== solid.page && solid.edge !== solid.ground && solid.top, solid);
}
await shot('1440-to-end');
{
  // 760 wide, where the panel is narrow: the same button over the same fade.
  await page.size(760, 900);
  await sleep(250);
  const narrow = { pill: await pill(), fade: await fade() };
  await shot('760-to-end');
  await page.size(1440, 900);
  await inPanel();
  await sleep(250);
  check('760 wide: the button stands 8 px over the box on its middle, and the transcript fades out above it as at 1440', narrow.pill.shows && narrow.pill.says === '4 new lines' && narrow.pill.over === 8 && Math.abs(narrow.pill.mid) <= 0.5 && clearOf(narrow.fade), narrow);
}
await page.key('h');
const keysOut = await pill();
await page.key('l');
await until(() => js('slk.session.active()'), 1000);
const keysBack = await pill();
check('with the keys in the thread beside it the button stays and G\'s cap goes: G is the thread\'s there; back in the panel the cap is back', keysOut.shows && !keysOut.cap && keysOut.says === '4 new lines' && keysBack.shows && keysBack.cap, { keysOut, keysBack });
await scrolled(`t.scrollTop += (${LASTROW}).getBoundingClientRect().bottom - t.getBoundingClientRect().bottom + 2`);
await sleep(200);
const partly = await pill();
await shot('1440-to-end-2-left');
await scrolled(`t.scrollTop += (${VET}).getBoundingClientRect().bottom - t.getBoundingClientRect().bottom + 2`);
await sleep(200);
const mostly = await pill();
await shot('1440-to-end-1-left');
check('the count drops as he scrolls down past what came in: "2 new lines" with the row of calls\' last line in view, "1 new line" with the text\'s', partly.shows && partly.says === '2 new lines' && mostly.shows && mostly.says === '1 new line' && mostly.fromEnd > 4, { partly, mostly });
await page.key('G');
await page.shot('session-stream-1440-to-end-G.png'); // the frame right after G
await sleep(200);
const byG = await pill();
const endFade = await fade();
await show(frame(29), underEarlier(29));
const follows = await pill();
check('G puts the transcript at its end and the button goes, and the fade with it; the next line comes with the transcript at its end still', !byG.shows && byG.fromEnd <= 4 && !endFade.on && !follows.shows && follows.fromEnd <= 4 && await js('slk.session.active()'), { byG, endFade, follows });
await scrolled('t.scrollTop = 0');
await sleep(200);
await show(frame(31), underEarlier(31));
const again = { pill: await pill(), want: news(29, 31) };
await page.click(`${PILL} > button`);
await page.shot('session-stream-1440-to-end-click.png'); // the frame right after the press
await sleep(200);
const byPress = { pill: await pill(), on: await js(`!!document.activeElement?.closest('.to-end')`), keys: await js('slk.session.active()') };
check('one more line comes in with him at the top again: "1 new line". A press on the button puts the transcript at its end, the button goes, and the keys stay in the panel, the cursor not on the button',
  again.want === 1 && again.pill.shows && again.pill.says === '1 new line' && !byPress.pill.shows && byPress.pill.fromEnd <= 4 && !byPress.on && byPress.keys, { again, byPress });
// An earlier turn's work that he opens from above the end is no news:
// its lines came in long ago.
await show(frame(32), underEarlier(32));
await folded();
await sleep(250);
await scrolled(`t.scrollTop += (${TURN}).getBoundingClientRect().top - t.getBoundingClientRect().bottom + 30`);
await sleep(200);
const shutUp = { pill: await pill(), open: await turnOpen() };
await page.click('#session details.sp-turnfold > summary');
await until(turnOpen, 1500);
await sleep(200);
const openedUp = { pill: await pill(), open: await turnOpen(), under: await js(`(() => { const foot = document.querySelector('#session .sp-scroll').getBoundingClientRect().bottom; return [...document.querySelectorAll('#session .sp-turnwork > *')].filter((e) => e.getBoundingClientRect().bottom > foot).length; })()`) };
check('he opens an ended turn\'s work from above the end, its lines running under the view\'s foot: no button, for nothing came in',
  !shutUp.pill.shows && shutUp.pill.fromEnd > 4 && !shutUp.open && openedUp.open && openedUp.under > 0 && !openedUp.pill.shows, { shutUp, openedUp });
await page.click('#session details.sp-turnfold > summary');
await folded();
await scrolled('t.scrollTop = t.scrollHeight');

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
// The turn's line as its time goes from one second to the next: how long a
// press on it would wait then (slk.clickWaits, 0: it acts now), and whether
// it is the control it was to a press that began before.
const overTick = async (from) => {
  const at = (s) => `Date.now = () => ${AT - 4} * 1000 + ${s} * 1000 + 300`;
  await js(`(() => { ${at(from)}; return true; })()`);
  await sleep(1700); // drawn, and still since
  return js(`new Promise((done) => {
    const el = document.querySelector('#session .sp-scroll .sp-turn'), b = el.querySelector('.sp-took').getBoundingClientRect();
    const [x, y] = [b.left + 4, (b.top + b.bottom) / 2], was = slk.identity(el), waited = slk.clickWaits(x, y);
    new MutationObserver((_, o) => {
      o.disconnect();
      requestAnimationFrame(() => requestAnimationFrame(() => done({ says: el.textContent.trim(), onIt: el.contains(document.elementFromPoint(x, y)), waited, waits: slk.clickWaits(x, y), same: slk.identity(el) === was })));
    }).observe(el, { childList: true, characterData: true, subtree: true });
    ${at(from + 1)};
  })`);
};
await js('(window.__realNow = Date.now, true)');
const ticks = [await overTick(9), await overTick(59)];
await js('(Date.now = window.__realNow, true)');
check('the second that goes by on a running turn\'s line moves nothing: a press on the line acts at once, and one that began before the second ends on what it began on', ticks.map((t) => t.says).join() === 'Working for 10 s,Working for 1 min 0 s' && ticks.every((t) => t.onIt && t.waited === 0 && t.waits === 0 && t.same), ticks);
// The same turn ended: the same line, which folds its work at a press now.
await show(frame(9));
await sleep(500);
const ends = js(`new Promise((done) => {
  const el = document.querySelector('#session .sp-scroll .sp-turn'), was = slk.identity(el);
  new MutationObserver((_, o) => {
    if (!el.textContent.startsWith('Worked for')) return;
    o.disconnect();
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const b = el.firstElementChild.getBoundingClientRect(), [x, y] = [b.left + 4, (b.top + b.bottom) / 2];
      done({ says: el.textContent.trim(), onIt: el.contains(document.elementFromPoint(x, y)), waits: slk.clickWaits(x, y), same: slk.identity(el) === was });
    }));
  }).observe(el, { childList: true, characterData: true, subtree: true });
})`);
await show(frame(9), fx(frame(9), 'session').replace(' data-live="true" open>', '>').replace(/Working for <span class="sp-took"[^>]*><\/span>/, 'Worked for 12 s'));
const turnEnded = await ends;
check('the turn ends: its line is another control, and a press on it waits the still time', turnEnded.says === 'Worked for 12 s' && turnEnded.onIt && turnEnded.waits > 0 && !turnEnded.same, turnEnded);
// An slk from before the page wrote the time: no clock on the transcript,
// slk's drawing and the figure in the turn's line.
const inLine = (now) => fx(frame(9), 'session').replace(` data-now="${AT}"`, '')
  .replace(/data-since="(\d+)">/, (_, since) => `data-since="${since}" data-now="${now}">${now - since} s`);
const olderDrew = await show(frame(9), inLine(AT));
await sleep(1300); // past the page's own second
const olderFirst = await turnLine();
const olderAgain = await show(frame(9), inLine(AT + 5));
const olderThen = await turnLine();
check('an slk that writes the time in the line itself: the page leaves each drawing\'s figure as it is', olderDrew && olderAgain && olderFirst === 'Working for 4 s' && olderThen === 'Working for 9 s', { olderDrew, olderFirst, olderAgain, olderThen });

done();
// page-test: areas=session
