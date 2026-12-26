// The clock of a check that skips the time it sleeps (clock/clock.mjs),
// held to what the checks on it count on: only waiting is skipped, what
// a slow machine takes over a step counts a tenth, every timer fires in its order and at its own time in the check and in the
// page, what is under way is let end first, and Chrome still draws every
// frame, in its order. It runs on that clock itself, on a page of its own.
//
//   node tools/pagetest/clock-skips.mjs   (tools/page-test.sh runs every check)
import http from 'node:http';
import net from 'node:net';
import { setTimeout as really } from 'node:timers/promises'; // which nothing here moves
import { browser, check, done, sleep } from './lib.mjs';

const took = () => Number(process.hrtime.bigint() / 1000000n); // the real clock, which nothing here moves
const PAGE = `<!DOCTYPE html><meta charset="utf-8"><title>clock</title>
<style>
  body { margin: 0; font: 16px sans-serif; }
  #moves { width: 100px; height: 20px; background: #258; transition: transform 7000ms linear; }
  #moves.on { transform: translateX(300px); }
</style>
<div id="moves"></div><div id="lines"></div><button id="b">b</button>`;
const server = http.createServer(async (req, res) => {
  if (req.url === '/') {
    res.setHeader('Content-Type', 'text/html');
    res.end(PAGE);
    return;
  }
  const held = Number(new URL(req.url, 'http://x').searchParams.get('after'));
  if (held) await sleep(held);
  res.end('x'.repeat(200000));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;
// The same server at the end of a slow line: a request is on its way for
// 200 ms of the real clock before it comes to the server.
const line = net.createServer((from) => {
  from.on('error', () => {});
  from.once('data', async (asked) => {
    from.pause();
    await really(200);
    const to = net.connect(server.address().port, '127.0.0.1');
    to.on('error', () => {});
    to.write(asked);
    from.pipe(to).pipe(from);
  });
});
await new Promise((r) => line.listen(0, '127.0.0.1', r));
const far = `http://127.0.0.1:${line.address().port}/`;

const page = await browser({ width: 800, height: 900 });
await page.open(url);
const { js } = page;
const both = async () => ({ check: performance.now(), page: await js('performance.now()') });

// The waiting goes, and the time does not.
const real = took();
const was = await both();
const date = await js('Date.now()');
const mineWas = [Date.now(), +new Date()];
await sleep(20000);
const is = await both();
const cost = took() - real;
check('a sleep of 20 s takes under 5', cost < 5000, { cost });
check('... and both clocks went on by 20 s, the page\'s with the check\'s', is.check - was.check >= 20000 && Math.abs((is.check - was.check) - (is.page - was.page)) < 250, { was, is });
const mineWent = [Date.now(), +new Date()].map((t, i) => t - mineWas[i]);
check('... and so did the date in the check, asked with Date.now and with new Date', mineWent.every((ms) => ms >= 19990 && ms < 20000 + cost + 250), { mineWent, cost });
const dated = (await js('Date.now()')) - date;
check('... and so did the date in the page', dated >= 20000 && dated < 20000 + cost + 250, { dated, cost });

// A step the machine is slow at is no wait: a second of it is a tenth.
const slowWas = await both();
await really(1000);
const slowIs = await both();
const slow = { check: slowIs.check - slowWas.check, page: slowIs.page - slowWas.page };
check('a second that goes by on the real clock with nothing waiting is a tenth of one on both', [slow.check, slow.page].every((ms) => ms >= 99 && ms < 200), slow);

const frame = await js('new Promise((r) => requestAnimationFrame((t) => r({ t, now: performance.now() })))');
check('a frame\'s time is the page\'s time then', frame.now - frame.t > -20 && frame.now - frame.t < 1000, frame);

// Every timer, in its order, at its own time.
const order = await js(`new Promise((end) => {
  const t0 = performance.now(), log = [];
  const say = (n, due) => log.push({ n, late: performance.now() - t0 - due });
  let ticks = 0;
  const every = setInterval(() => { say('every ' + ++ticks, ticks * 400); if (ticks === 4) clearInterval(every); }, 400);
  setTimeout(() => say('900', 900), 900);
  setTimeout(() => { say('300', 300); setTimeout(() => say('300 + 250', 550), 250); }, 300);
  const never = setTimeout(() => say('cleared', 0), 700);
  setTimeout(() => clearTimeout(never), 600);
  setTimeout(() => { say('2000', 2000); end(log); }, 2000);
})`);
check('the page\'s timers fire in their order, a cleared one never', order.map((o) => o.n).join(', ') === '300, every 1, 300 + 250, every 2, 900, every 3, every 4, 2000', order);
check('... none early and none 60 ms late', order.every((o) => o.late > -1 && o.late < 60), order);
const mine = [];
const t0 = performance.now();
await Promise.all([1500, 500, 1000].map((ms) => sleep(ms).then(() => mine.push({ ms, late: performance.now() - t0 - ms }))));
check('the check\'s own fire in their order and at their time too', mine.map((m) => m.ms).join() === '500,1000,1500' && mine.every((m) => m.late > -1 && m.late < 60), mine);
await js(`(() => { const t0 = performance.now(); window.__log = []; for (const ms of [900, 300, 600, 1300]) setTimeout(() => window.__log.push({ ms, late: performance.now() - t0 - ms }), ms); return true; })()`);
await sleep(1100);
const theirs = await js('window.__log');
check('while the check sleeps 1100 ms, the page\'s timers of 300, 600 and 900 fire in that order at their time, and one of 1300 does not', theirs.map((t) => t.ms).join() === '300,600,900' && theirs.every((t) => t.late > -1 && t.late < 60), theirs);

// What is under way is let end before the clock goes on.
const under = await js(`(async () => {
  const first = (work, ms) => Promise.race([work.then(() => 'the work'), new Promise((r) => setTimeout(() => r('the timer'), ms))]);
  const pictures = async () => { for (let i = 0; i < 40; i++) await new Promise((r) => { const p = new Image(); p.onload = p.onerror = r; p.src = '/picture?' + i; }); };
  return { onItsWay: await first(fetch('${far}at-once', { mode: 'no-cors' }), 3000), pictures: await first(pictures(), 3000) };
})()`);
check('a timer of 3 s waits for a request that is 200 ms on its way to the server', under.onItsWay === 'the work', under);
check('... for 40 pictures, one asked for after another, whose requests only the server knows of', under.pictures === 'the work', under);
const races = await js(`(async () => {
  const first = (work, ms) => Promise.race([work.then(() => 'the work'), new Promise((r) => setTimeout(() => r('the timer'), ms))]);
  const answers = async () => { for (let i = 0; i < 40; i++) await fetch('/at-once').then((r) => r.text()); };
  const frames = async () => { for (let i = 0; i < 40; i++) await new Promise((r) => requestAnimationFrame(() => { const t = performance.now(); while (performance.now() < t + 6); r(); })); };
  const paint = (i) => new Promise((r) => {
    new PerformanceObserver((l, o) => l.getEntries().some((e) => e.identifier === 'paint-' + i) && (o.disconnect(), r())).observe({ type: 'element' });
    const p = document.createElement('p');
    p.textContent = 'paint ' + i;
    p.setAttribute('elementtiming', 'paint-' + i);
    document.getElementById('lines').replaceChildren(p);
  });
  const paints = [];
  for (let i = 0; i < 10; i++) paints.push(await first(paint(i), 3000));
  return { answers: await first(answers(), 3000), frames: await first(frames(), 3000), paints: paints.filter((x) => x !== 'the work').length };
})()`);
check('... for 40 answers the server gives at once, one asked for after another', races.answers === 'the work', races);
check('... for 40 frames with 6 ms of work in each, one asked for after another', races.frames === 'the work', races);
check('... and for Chrome\'s word that it showed a line, 10 times of 10', races.paints === 0, races);
const held = await js(`(async () => {
  const race = (after, ms) => Promise.race([fetch('/held?after=' + after).then((r) => r.text()).then(() => 'answer'), new Promise((r) => setTimeout(() => r('timer'), ms))]);
  return [await race(800, 1200), await race(1200, 800)];
})()`);
check('an answer held for 800 ms comes before a timer of 1200, and one held for 1200 after a timer of 800', held.join() === 'answer,timer', held);

// A wait of the check's that starts while the clocks go ahead is whole.
// The page is there first, so what a timer of the page's sets off reaches
// the check before the check's own clock has moved.
const inFlight = { answers: [], sleeps: [] };
for (let i = 0; i < 20; i++) {
  inFlight.answers.push(Math.round(await js("new Promise((r) => setTimeout(async () => { const t0 = performance.now(); await (await fetch('/held?after=300')).text(); r(performance.now() - t0); }, 500))")));
  const t0 = await js('performance.now()');
  await js('new Promise((r) => setTimeout(r, 500))');
  await sleep(300);
  inFlight.sleeps.push(Math.round((await js('performance.now()')) - t0));
}
check('a stub that answers 300 ms after a request, asked by a timer of the page\'s, takes 300 ms, 20 times of 20', inFlight.answers.every((ms) => ms >= 299 && ms < 400), inFlight.answers);
check('the check waits for a timer of the page\'s of 500 ms and then sleeps 300: the page went on by 800, 20 times of 20', inFlight.sleeps.every((ms) => ms >= 799 && ms < 900), inFlight.sleeps);

// Every frame, in its order. Chrome gives a presentation time in steps of
// 4 ms, and on a loaded machine shows two frames at one time now and then
// (with its everyday settings too, docs/fork.md): two lines can have the
// same time, and none an earlier one than the line before.
const drawn = (work) => js(`new Promise((end) => {
  const N = 40, made = [], seen = new Map(), lines = document.getElementById('lines');
  lines.replaceChildren();
  const all = () => { o.disconnect(); end({ made, seen: made.map((_, i) => seen.get('${work}-' + i) ?? null) }); };
  const o = new PerformanceObserver((l) => {
    for (const e of l.getEntries()) seen.set(e.identifier, e.presentationTime || e.renderTime);
    if (seen.size === N) all();
  });
  o.observe({ type: 'element' });
  setTimeout(all, 5000);
  const next = (i) => requestAnimationFrame(() => {
    const p = document.createElement('p');
    p.style.cssText = 'margin:0;height:14px;line-height:14px';
    p.textContent = 'line ' + i;
    p.setAttribute('elementtiming', '${work}-' + i);
    lines.append(p);
    made.push(performance.now());
    while (performance.now() < made[i] + ${work});
    if (i + 1 < N) next(i + 1);
  });
  next(0);
})`);
for (const [work, how] of [[6, 'with 6 ms of work in each'], [0, 'as fast as they come']]) {
  const { made, seen } = await drawn(work);
  check(`40 lines added in 40 frames, ${how}, are all drawn before a timer of 5 s, none before it was added or before the one before`, seen.length === 40 && seen.every((t, i) => t !== null && t > made[i] && (!i || t >= seen[i - 1])), { made, seen });
}

// An animation ends at its own time, and stands between until then; its
// end comes before a timer due after it.
const moving = await js(`new Promise((end) => {
  const el = document.getElementById('moves');
  const x = () => new DOMMatrix(getComputedStyle(el).transform).m41;
  const t0 = performance.now(), at = {};
  el.addEventListener('transitionend', () => end({ ...at, ended: performance.now() - t0 }));
  el.classList.add('on');
  x();
  setTimeout(() => { at.half = x(); }, 3500);
  setTimeout(() => end({ ...at, ended: null }), 20000);
})`);
check('a transition of 7 s is half way at 3.5 and ends at 7, before a timer of 20 s', moving.half > 140 && moving.half < 160 && moving.ended > 6950 && moving.ended < 7200, moving);

// An input's time is on the page's clock, also a time that was skipped.
await js("(window.__ts = [], document.addEventListener('click', (e) => window.__ts.push([e.timeStamp, performance.now()])), true)");
await sleep(3000);
await page.click('#b');
await sleep(100);
const [pressed] = await js('window.__ts');
check('a press\'s time is the page\'s time then', pressed && pressed[1] - pressed[0] >= 0 && pressed[1] - pressed[0] < 100, pressed);

const counts = () => js('navigator.userActivation.isActive');
const atOnce = await counts();
await sleep(6000);
check('a press counts as his for 5 s of that clock (navigator.userActivation), not for 6', atOnce && !(await counts()), { atOnce });

// The next document goes on from where this one was.
const before = await js('Date.now()');
await page.open(url);
const after = await js('Date.now()');
check('a page opened again starts at the date the last one had come to', after >= before && after < before + 5000, { before, after });

line.close();
server.close();
done();
// page-test: gate areas=server
