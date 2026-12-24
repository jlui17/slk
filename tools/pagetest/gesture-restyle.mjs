// What the reader's everyday gestures make the page restyle, on a
// conversation of 1,000 messages beside an open thread, the pinned
// sidebar drawn: the elements of Chrome's style recalcs
// (UpdateLayoutTree's elementCount, in a devtools.timeline trace) from
// the gesture to two frames after it, for j and k, the pointer onto the
// next message, a letter in the reply box and in the channel's box, a
// reaction arriving, a thread opening beside the conversation, a pinned
// row's state changing, and a line arriving in the Claude Code panel
// (which shows only in the thread view). Each is tried 3 times, and the
// row takes the median.
// A :has() whose subject is the frame (resize.css's
// .frame:has(> #pinned > *) was one) puts the frame in every :has()
// invalidation, and with it every element any :has() rule styles below
// its subject: j restyled about 1,390 of the page's 10,100 elements, a
// reaction 1,640, a letter 510; with the frame's has-pinned class in its
// place each is 108 to 215. The bound, 300, is under a third of the
// smallest of those before. Real parts on the stub; invented content.
//
//   node tools/pagetest/gesture-restyle.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { setup, check, sleep, state } from './questions/stub.mjs';
import { fixture, done } from './lib.mjs';

const BOUND = 300;
const THREAD = 'C1/1796290860.000100';
const h = await setup('gesture-restyle');
const { js, page, s } = h;
await h.reset({ width: 1440, thread: true });
state.fillers = 1000;
s.push('channel');
await h.until(() => js(`!!document.getElementById('c-3.999')`), 10000);
await h.frame();
const shown = await js(`({ view: document.getElementById('frame').dataset.view, sidebar: !!document.querySelector('#pinned .pn'), messages: document.querySelectorAll('#channel article.msg').length, thread: !!document.querySelector('#thread .msgs')?.dataset.thread })`);

// restyled is what act makes the page restyle, to two frames after it.
async function restyled(act) {
  const events = [];
  let complete;
  const completed = new Promise((res) => (complete = res));
  const stop = page.listen((m) => {
    if (m.method === 'Tracing.dataCollected') events.push(...m.params.value);
    if (m.method === 'Tracing.tracingComplete') complete();
  });
  await page.cdp('Tracing.start', { categories: 'devtools.timeline', transferMode: 'ReportEvents' });
  await js(`console.timeStamp('gesture-start')`);
  await act();
  await h.frame();
  await h.frame();
  await js(`console.timeStamp('gesture-end')`);
  await page.cdp('Tracing.end');
  await completed;
  stop();
  const at = (name) => events.find((e) => e.name === 'TimeStamp' && e.args?.data?.message === name)?.ts;
  const [a, b] = [at('gesture-start'), at('gesture-end')];
  if (!a || !b) return null;
  const recalcs = events.filter((e) => e.name === 'UpdateLayoutTree' && e.ts >= a && e.ts < b);
  return { elements: recalcs.reduce((k, e) => k + (e.args?.elementCount || 0), 0), ms: +(recalcs.reduce((k, e) => k + (e.tdur || e.dur || 0), 0) / 1000).toFixed(2) };
}

const rows = [];
async function gesture(name, prep, act) {
  const tries = [];
  for (let i = 0; i < 3; i++) {
    await prep?.(i);
    await sleep(1200);
    tries.push(await restyled(() => act(i)));
  }
  const counts = tries.map((t) => t?.elements ?? null);
  const median = counts.includes(null) ? null : [...counts].sort((x, y) => x - y)[1];
  rows.push({ name, median, tries });
}

const center = (id) => js(`(() => { const r = document.getElementById(${JSON.stringify(id)}).getBoundingClientRect(); return [r.left + 200, r.top + r.height / 2]; })()`);
await gesture('j', async (i) => { if (i === 0) await h.sel('c-3.500'); }, () => page.key('j'));
await gesture('k', null, () => page.key('k'));
await gesture('the pointer onto the next message', async () => {
  await h.sel('c-3.400');
  const [x, y] = await center('c-3.400');
  await page.mouse(x, y, false);
  await sleep(1300);
}, async () => {
  const [x, y] = await center('c-3.401');
  await page.mouse(x, y, false);
});
await gesture('a letter in the reply box', async (i) => { if (i === 0) await page.click('#box'); }, () => page.key('a'));
await gesture("a letter in the channel's box", async (i) => { if (i === 0) await page.click('#col-chan textarea'); }, () => page.key('a'));
await js(`for (const t of document.querySelectorAll('#col-chan textarea, #box')) t.value = ''`);
await h.blur();
await gesture('a reaction arriving', null, async (i) => {
  state.eyes = i % 2 ? '' : 'false';
  s.push('channel');
  await h.until(() => js(`!!document.querySelector('#c-5\\\\.0 .react') === ${i % 2 === 0}`), 5000);
});
await gesture('a thread opening beside the conversation', async () => {
  state.thread = false;
  s.push('head', 'thread', 'box');
  await h.until(() => js(`!document.querySelector('#thread .msgs')?.dataset.thread`), 5000);
}, async () => {
  state.thread = true;
  s.push('head', 'thread', 'box');
  await h.until(() => js(`!!document.querySelector('#thread .msgs')?.dataset.thread`), 5000);
});
const day = fs.readFileSync(fixture('pinned', 'day.html'), 'utf8');
await gesture("a pinned row's state changing", null, async (i) => {
  const want = `Halted ${19 + i} h`;
  state.pinned = day.replace('Halted 18 h', want);
  s.push('pinned');
  await h.until(() => js(`document.getElementById('pinned').textContent.includes(${JSON.stringify(want)})`), 5000);
});
// The panel's frames are the fake claude's turn (session-stream.mjs's),
// moved to this stub's thread.
const turn = (n) => fs.readFileSync(fixture('session', `stream-${String(n).padStart(2, '0')}`, 'session.html'), 'utf8').replaceAll('C12/1796835120.000100', THREAD);
state.session = turn(4);
s.push('session');
await h.caughtUp();
await page.endHold();
await page.asReader("(slk.pinned.view('thread'), 0)");
await page.endHold();
const panel = await h.until(() => js(`document.getElementById('frame').classList.contains('session-open')`), 5000);
await gesture('a line arriving in the Claude Code panel', null, async (i) => {
  const lines = () => js(`document.getElementById('session').textContent.length`);
  const was = await lines();
  state.session = turn(5 + i);
  s.push('session');
  await h.until(async () => (await lines()) !== was, 5000);
});

console.log('INFO what each gesture restyled (median elements; each try elements and ms of the thread)', JSON.stringify({ shown, panel, rows }));
check('the conversation holds 1,000 messages beside the thread in the Slack view, with the sidebar drawn, and the Claude Code panel shows in the thread view', shown.view === 'slack' && shown.sidebar && shown.messages > 1000 && shown.thread && panel, { shown, panel });
for (const r of rows) check(`${r.name} restyles fewer than ${BOUND} elements of the page (median of 3)`, r.median !== null && r.median > 0 && r.median < BOUND, r);
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
