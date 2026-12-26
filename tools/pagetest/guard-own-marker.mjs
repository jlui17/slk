// The click guard puts a marker into the page for each move, to learn when
// the reader could see it (page.js, whenShown), and takes it out again.
// The page took both for changes of its own: a gesture that moved
// anything measured every control three times, twice for the marker alone,
// and in the frames of a scroll what his wheel brought up was not his, so
// his click on it waited 400 ms.
//
// The rows, on 200 messages: his wheel, j to a message out of view and his
// pointer going to the next message measure once each, with a marker put
// in and gone. And his wheel brings up a mention never in view before,
// with a marker put in in the task of its scroll: a click at once acts.
// With a change of the page beside the marker, or another node beside it
// (put in apart from it, or with it in one go), the click waits; and so it
// does with a node of the marker's class put in the body, which is no marker.
//
//   node tools/pagetest/guard-own-marker.mjs   (tools/page-test.sh runs every check)
import { setup, sleep, check, state } from './questions/stub.mjs';
import { done } from './lib.mjs';

const h = await setup('guard-own-marker');
const { js, page, s } = h;
const N = 200;
const SAID = 'The page moved. Click again.';
await h.reset({ width: 1440, thread: true });
state.fillers = N;
s.push('channel');
await h.until(() => js(`!!document.getElementById('c-3.${N - 1}')`), 10000);
// Kept: the markers put in, and what each measure had to go on.
await js(`(() => {
  window.__marks = 0;
  new MutationObserver((l) => { for (const m of l) for (const n of m.addedNodes) if (n.className === 'shown-mark') window.__marks++; }).observe(document.documentElement, { childList: true });
  return 0;
})()`);
const settled = () => h.until(() => js("!document.querySelector('.shown-mark')"), 3000);
const wheel = (by) => page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 700, y: 450, deltaX: 0, deltaY: by, pointerType: 'mouse' });
// over runs act and says how many measures the guard made, and how many
// markers it put in, until all that act asked for is over.
async function over(act) {
  await settled();
  await sleep(600);
  const was = await js('({ measures: slk.clickGuardCost().measures, marks: __marks })');
  await act();
  await sleep(500);
  await settled();
  await h.frame();
  const now = await js('({ measures: slk.clickGuardCost().measures, marks: __marks })');
  return { measures: now.measures - was.measures, marks: now.marks - was.marks };
}
const once = (what, r) => check(`${what}: the guard measures once, though it put a marker in and took it out`, r.measures === 1 && r.marks >= 1, r);

await h.sel(`c-3.${N / 2}`);
await page.mouse(700, 450, false);
once('a turn of his wheel', await over(() => wheel(-100)));
await over(() => wheel(-900));
once('j to a message out of view', await over(() => page.key('j')));
once('his pointer going to the next message', await over(async () => {
  const [x, y] = await js(`(() => { const m = document.elementFromPoint(700, 450).closest('article.msg').nextElementSibling.getBoundingClientRect(); return [700, Math.round((m.top + m.bottom) / 2)]; })()`);
  await page.mouse(x, y, false);
}));

await page.timedPresses();
// bring puts a mention in a message far up, 300 px above the view, and has
// his wheel bring it under his resting pointer, beside running in the task
// of that scroll's event; then he clicks at once.
let far = N / 2;
async function bring(row, beside) {
  far -= 20;
  await js(`(() => {
    const st = document.querySelector('#chan-stream'), m = document.getElementById('c-3.${far}');
    window.__c = document.querySelector('#channel button.mention').cloneNode(true);
    window.__clicked = 0;
    __c.addEventListener('click', () => window.__clicked++);
    window.__toasts = [];
    window.__toast ||= slk.toast;
    slk.toast = (x, k) => (window.__toasts.push(String(x)), window.__toast.call(slk, x, k));
    m.querySelector('.body').append(__c);
    slk.ownScroll(st, () => { st.scrollTop += __c.getBoundingClientRect().bottom - st.getBoundingClientRect().top + 300; });
    return 0;
  })()`);
  await settled();
  await sleep(600);
  await settled();
  const [x, y] = await js("(() => { const b = __c.getBoundingClientRect(); return [Math.round((b.left + b.right) / 2), Math.round((b.top + b.bottom) / 2)]; })()");
  await js(`(document.querySelector('#chan-stream').addEventListener('scroll', () => { ${beside} }, { once: true }), 0)`);
  await js(`(window.__came = new Promise((ok) => {
    const end = performance.now() + 3000;
    const tick = () => (__c.contains(document.elementFromPoint(${x}, 450)) ? requestAnimationFrame(() => requestAnimationFrame(() => ok({ waits: slk.clickWaits(${x}, 450), when: performance.now() }))) : performance.now() > end ? ok(null) : requestAnimationFrame(tick));
    tick();
  }), 0)`);
  await page.mouse(x, 450, false);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y: 450, deltaX: 0, deltaY: y - 450, pointerType: 'mouse' });
  const came = await js('__came');
  if (!came) throw new Error(`${row}: his wheel did not bring the mention under his pointer`);
  page.refusedPress(`${row}: a click at once on what his wheel brought up`, { at: came.when });
  for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, x, y: 450, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1, pointerType: 'mouse' });
  await h.frame();
  const did = await js('({ clicked: __clicked, toasts: __toasts })');
  return { waits: Math.round(came.waits), out: did.clicked && !did.toasts.includes(SAID) ? 'acted' : !did.clicked && did.toasts.includes(SAID) ? 'refused' : 'neither' };
}
const alone = await bring('a marker alone', 'slk.shownStamp();');
check('his wheel brought up a mention and the guard put a marker in in that frame: a click at once acts', alone.out === 'acted' && alone.waits === 0, alone);
const changed = await bring('a change beside the marker', "slk.shownStamp(); __c.style.outline = '1px dashed';");
check('the same, with a change of the page beside the marker: a click at once does nothing and says why', changed.out === 'refused' && changed.waits > 0, changed);
const added = await bring('a node beside the marker', "slk.shownStamp(); document.documentElement.append(document.createElement('i'));");
check('the same, with another node put beside the marker: a click at once does nothing and says why', added.out === 'refused' && added.waits > 0, added);
const markerLike = "const like = document.createElement('i'); like.className = 'shown-mark';";
const together = await bring('a marker and a node put in in one go', `${markerLike} document.documentElement.append(like, document.createElement('i'));`);
check('the same, with a marker and another node put in in one go: a click at once does nothing and says why', together.out === 'refused' && together.waits > 0, together);
await js("(document.querySelectorAll('html > i').forEach((n) => n.remove()), 0)");
const inBody = await bring("a node of the marker's class in the body", `${markerLike} document.body.append(like);`);
check("the same, with a node of the marker's class put in the body: a click at once does nothing and says why", inBody.out === 'refused' && inBody.waits > 0, inBody);
done();
// page-test: areas=hold-press
