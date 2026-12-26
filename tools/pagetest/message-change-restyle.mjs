// What a message changed in the middle of a long conversation makes the
// page restyle: on a stream of 1,000 messages, the elements of Chrome's
// style recalcs (UpdateLayoutTree's elementCount, in a devtools.timeline
// trace) from the change to two frames after it, for a message replaced
// in place (as slk.swap puts in a message whose reaction, edit or reply
// count changed), one taken out (a delete), and one put in above the
// first (older messages coming in). Each is tried 3 times, and the row
// takes the median.
// A sibling rule whose subject is any element (page.css's
// .body > * + * was one) makes Chrome restyle the whole parent at every
// element put in or taken out anywhere on the page: a message replaced
// in the middle restyled about 18,300 elements, 25 to 30 ms of the
// thread; with each such rule naming what it follows or styles
// (:where(:not(:first-child)), the list item's paragraph by its class)
// one replaced or taken out restyles 0 to 4. The bound, 500, is well under one
// element a message. A message put in above the first restyles more:
// the first child changing schedules the sibling rules' descendant
// sets on the parent (each p, li, ul, ol and kbd of the conversation,
// about 4,100 elements here, against 40,800 before), so its row's bound
// is 8,000. Real page on the stub; invented content.
//
//   node tools/pagetest/message-change-restyle.mjs   (tools/page-test.sh runs every check)
import { setup, check, sleep } from './questions/stub.mjs';
import { done } from './lib.mjs';

const BOUND = 500;
const FIRST_BOUND = 8000;
const h = await setup('message-change-restyle');
const { js, page } = h;
await h.reset({ width: 1440, thread: true });
await js(`(async () => {
  const ch = document.getElementById('channel').firstElementChild;
  const one = ch.querySelector('article.msg');
  for (let i = 0; i < 1000; i++) { const m = one.cloneNode(true); m.id = 'c-k.' + i; ch.append(m); }
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
})()`);
const messages = await js(`document.querySelectorAll('#channel article.msg').length`);

// restyled is what expr, run in the page, makes it restyle to two frames
// after it.
async function restyled(expr) {
  const events = [];
  let complete;
  const completed = new Promise((res) => (complete = res));
  const stop = page.listen((m) => {
    if (m.method === 'Tracing.dataCollected') events.push(...m.params.value);
    if (m.method === 'Tracing.tracingComplete') complete();
  });
  await page.cdp('Tracing.start', { categories: 'devtools.timeline', transferMode: 'ReportEvents' });
  await js(`(async () => {
    console.timeStamp('change-start');
    ${expr};
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    console.timeStamp('change-end');
  })()`);
  await page.cdp('Tracing.end');
  await completed;
  stop();
  const at = (name) => events.find((e) => e.name === 'TimeStamp' && e.args?.data?.message === name)?.ts;
  const [a, b] = [at('change-start'), at('change-end')];
  if (!a || !b) return null;
  const recalcs = events.filter((e) => e.name === 'UpdateLayoutTree' && e.ts >= a && e.ts < b);
  return { elements: recalcs.reduce((k, e) => k + (e.args?.elementCount || 0), 0), ms: +(recalcs.reduce((k, e) => k + (e.tdur || e.dur || 0), 0) / 1000).toFixed(2) };
}

const rows = [];
async function change(name, expr, bound = BOUND) {
  const tries = [];
  for (let i = 0; i < 3; i++) {
    await sleep(500);
    tries.push(await restyled(expr.replaceAll('$I', String(i))));
  }
  const counts = tries.map((t) => t?.elements ?? null);
  rows.push({ name, bound, median: counts.includes(null) ? null : [...counts].sort((x, y) => x - y)[1], tries });
}
await change('a message replaced in place in the middle', `const m = document.getElementById('c-k.500'); m.replaceWith(m.cloneNode(true))`);
await change('a message taken out of the middle', `document.getElementById('c-k.' + (300 + $I * 100)).remove()`);
await change('a message put in above the first', `const ch = document.getElementById('channel').firstElementChild; const m = document.getElementById('c-k.999').cloneNode(true); m.id = 'c-older.$I'; ch.prepend(m)`, FIRST_BOUND);

console.log('INFO what each change restyled (median elements; each try elements and ms of the thread)', JSON.stringify({ messages, rows }));
check('the stream holds over 1,000 messages', messages > 1000, messages);
for (const r of rows) check(`${r.name} restyles fewer than ${r.bound} elements of the page (median of 3)`, r.median !== null && r.median < r.bound, r);
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=thread
