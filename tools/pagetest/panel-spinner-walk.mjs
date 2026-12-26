// What a frame costs before its paint while the Claude Code panel's
// spinner turns beside a long transcript. Chrome walks the elements that
// share a moving mark's stacking context before each frame it draws
// (PrePaint, in a devtools.timeline trace). The transcript's blocks were
// in the spinner's, and the walk took all of them in: 3 ms of every frame
// with a transcript of 13,000 elements. Each block is isolated
// (session.css, .sp-scroll > *), as each message of a stream is, and the
// walk leaves them out.
//
// The row: the median walk of 30 frames, in the page thread's CPU time,
// with the transcript long is less than BOUND ms over the same with it
// short, in the same page. Real page on the stub; invented content.
//
//   node tools/pagetest/panel-spinner-walk.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { setup, check, sleep, state } from './questions/stub.mjs';
import { done, fixture } from './lib.mjs';

const BOUND = 0.5;
const h = await setup('panel-spinner-walk');
const { js, page, s } = h;
await h.reset({ width: 1440, thread: true });
state.session = fs.readFileSync(fixture('session', 'stream-reply-coming', 'session.html'), 'utf8').replaceAll('C12/1796835120.000100', 'C1/1796290860.000100');
s.push('session');
await sleep(300);
await page.asReader("(slk.pinned.view('thread'), 0)");
const open = await h.until(() => js(`document.getElementById('frame').classList.contains('session-open')`), 5000);

// walk is the median PrePaint of 30 frames, in ms.
async function walk() {
  await sleep(500);
  const events = [];
  let complete;
  const completed = new Promise((res) => (complete = res));
  const stop = page.listen((m) => {
    if (m.method === 'Tracing.dataCollected') events.push(...m.params.value);
    if (m.method === 'Tracing.tracingComplete') complete();
  });
  await page.cdp('Tracing.start', { categories: 'devtools.timeline', transferMode: 'ReportEvents' });
  await js(`(async () => { for (let i = 0; i < 30; i++) await new Promise((r) => requestAnimationFrame(r)); })()`);
  await page.cdp('Tracing.end');
  await completed;
  stop();
  const ms = events.filter((e) => e.name === 'PrePaint' && e.ph === 'X').map((e) => (e.tdur ?? e.dur) / 1000).sort((a, b) => a - b);
  return { frames: ms.length, ms: ms.length ? +ms[ms.length >> 1].toFixed(2) : null };
}
const short = await walk();
const elements = await js(`(() => {
  const d = document.createElement('div');
  d.innerHTML = '<p><span>A line of an invented reply.</span></p>'.repeat(6000);
  document.querySelector('#session .sp-scroll').prepend(d);
  return document.querySelectorAll('#session .sp-scroll *').length;
})()`);
const long = await walk();
const turning = await js(`document.getAnimations().filter((a) => a.effect.target.closest('#session .sp-head') && a.playState === 'running').length`);
console.log('INFO the walk before a frame (frames, median ms)', JSON.stringify({ elements, turning, short, long }));
check('the panel shows with its spinner turning, over 12,000 elements in the long transcript, and at least 20 frames of each', open && turning === 1 && elements > 12000 && short.frames >= 20 && long.frames >= 20, { open, turning, elements, short, long });
check(`the walk before a frame with the long transcript takes less than ${BOUND} ms more than with the short one`, long.ms !== null && short.ms !== null && long.ms - short.ms < BOUND, { short, long });
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=session
