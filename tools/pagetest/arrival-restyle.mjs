// What a message arriving makes the page restyle, on a stream of 1,000
// messages in the Slack view with the sidebar drawn: the elements of
// Chrome's style recalc (UpdateLayoutTree's elementCount, in a
// devtools.timeline trace) from the arrival's append to two frames
// later, for the first arrival after a quiet moment and the one after it,
// with the reader's pointer on the conversation.
// A rule whose subject is high in the page and whose :has() looks below
// it (picker.css's .frame:has(#pinned .pn) was one) is invalidated by
// every insertion under it, and restyled about 4,400 elements an
// arrival, 20 to 70 ms of the thread; with the frame's has-pinned class
// in its place an arrival restyles about 94. The bound, 500, is well
// under one element a message. Real arrivals on the stub; invented
// content.
//
//   node tools/pagetest/arrival-restyle.mjs   (tools/page-test.sh runs every check)
import { setup, check, sleep } from './questions/stub.mjs';
import { done } from './lib.mjs';

const BOUND = 500;
const h = await setup('arrival-restyle');
const { js, page } = h;
await h.reset({ width: 1440, thread: true });
// The reader's pointer rests on the conversation, long enough for the
// page to take it as resting there (1.3 s, as pointer-cost's arrivals):
// the cost shows only while a message is under the pointer (with none,
// an arrival restyled under 100 elements before the fix too), so each
// round says it had one.
await page.mouse(700, 400, false);
await h.frame();
await h.frame();
await sleep(1300);
await js(`(async () => {
  const ch = document.getElementById('channel').firstElementChild;
  const one = ch.querySelector('article.msg');
  for (let i = 0; i < 1000; i++) { const m = one.cloneNode(true); m.id = 'c-k.' + i; ch.append(m); }
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
})()`);
const state = await js(`({ view: document.getElementById('frame').dataset.view, sidebar: !!document.querySelector('#pinned .pn'), messages: document.querySelectorAll('#channel article.msg').length })`);
const rounds = [];
for (let r = 0; r < 3; r++) {
  await sleep(1500);
  const events = [];
  let complete;
  const completed = new Promise((res) => (complete = res));
  const stop = page.listen((m) => {
    if (m.method === 'Tracing.dataCollected') events.push(...m.params.value);
    if (m.method === 'Tracing.tracingComplete') complete();
  });
  await page.cdp('Tracing.start', { categories: 'devtools.timeline', transferMode: 'ReportEvents' });
  await js(`(async () => {
    const ch = document.getElementById('channel').firstElementChild;
    const one = ch.querySelector('article.msg');
    const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    console.timeStamp('arrival-first'); const a = one.cloneNode(true); a.id = 'c-a${r}'; ch.append(a); await frames();
    await new Promise((r) => setTimeout(r, 40));
    console.timeStamp('arrival-next'); const b = one.cloneNode(true); b.id = 'c-b${r}'; ch.append(b); await frames();
    console.timeStamp('arrival-end');
  })()`);
  await page.cdp('Tracing.end');
  await completed;
  stop();
  const at = (name) => events.find((e) => e.name === 'TimeStamp' && e.args?.data?.message === name)?.ts;
  const [a, b, end] = [at('arrival-first'), at('arrival-next'), at('arrival-end')];
  const restyle = (t0, t1) => {
    const recalcs = events.filter((e) => e.name === 'UpdateLayoutTree' && e.ts >= t0 && e.ts < t1);
    return { elements: recalcs.reduce((k, e) => k + (e.args?.elementCount || 0), 0), ms: +(recalcs.reduce((k, e) => k + (e.tdur || e.dur || 0), 0) / 1000).toFixed(2) };
  };
  const hovered = await js(`document.querySelectorAll('#channel article.msg:hover').length`);
  rounds.push(a && b && end ? { first: restyle(a, b), next: restyle(b, end), hovered } : null);
}
console.log('INFO what each arrival restyled (elements, ms of the thread)', JSON.stringify({ state, rounds }));
check('the stream holds 1,000 messages in the Slack view, with the sidebar drawn and a message under the pointer in each round', state.view === 'slack' && state.sidebar && state.messages > 1000 && rounds.every((r) => r?.hovered === 1), { state, hovered: rounds.map((r) => r?.hovered) });
check(`a message arriving after a quiet moment, and the next one, each restyle fewer than ${BOUND} elements of the page (in each of 3 rounds)`, rounds.every((r) => r && r.first.elements > 0 && r.first.elements < BOUND && r.next.elements > 0 && r.next.elements < BOUND), rounds);
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=hold-press
