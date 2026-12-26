// still-folds: what a shut fold of the Claude Code transcript hides was
// not on screen. When the page or slk's redraw opens the fold under his
// resting pointer, a click at once on what appeared there does nothing
// and says why, as on anything that just appeared (page.js, clickStill).
// Chrome lays out a shut fold's content (it is content-visibility:
// hidden, not display: none), so its controls have boxes in the window
// all along: judged by box alone they had been still there for minutes,
// and the click acted. A fold his own click or key opens shows what he
// asked for: his next click in it acts at once.
//
//   page     the page opens the fold
//   hover    the same, in the task of a 1 px move of his
//   after    the same, 30 ms after his click elsewhere
//   held     the same, while he holds the button down elsewhere
//   again    his click opened it, and the page shut it and opened it again
//   redraw   slk draws the panel again with the turn stopped, its fold open
//   new      the same, with what the fold holds changed, so drawn as new
//   later    his click a moment after the fold opened acts
//   line     the page opens the fold: a click at once on its line, on
//            screen all along, acts
//   own      his click on the turn's line opens it, then his click in it
//   inner    his click opens a row of the work, then his click in it
//   key      his o opens the turn, then his click in it
//
// Every press is a real one. Invented content (fixture/session/long).
//
//   node tools/pagetest/still-folds.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { setup, check, sleep } from './questions/stub.mjs';
import { done, fixture } from './lib.mjs';

const SAID = 'The page moved. Click again.';
const h = await setup('still-folds');
const { js, page } = h;
await h.reset({ width: 1440, thread: true });
const html = fs.readFileSync(fixture('session', 'long', 'session.html'), 'utf8').replace(/data-thread="[^"]*"/, 'data-thread="C1/1796290860.000100"').replace(/data-team="[^"]*"/, 'data-team="T1"');
const draw = (html) => js(`(() => {
  const t = document.createElement('template');
  t.innerHTML = ${JSON.stringify(html)};
  slk.parts.get('session').apply(t.content);
  slk.redrawMarks();
})()`);
await draw(html);
await page.asReader("(slk.pinned.view('thread'), 0)");
await js('(window.__toasts = [], (() => { const own = slk.toast; slk.toast = (t, k) => (__toasts.push(String(t)), own.call(slk, t, k)); })(), 0)');

// The turn fold judged, its line, and the first fold in its work.
const TURN = "document.querySelector('#session details.sp-turnfold[data-fold=\"t0\"]')";
const LINE = `${TURN}.querySelector(':scope > summary')`;
const WORK = `${TURN}.querySelector('.sp-turnwork summary')`;
const GROUP = `${TURN}.querySelector('.sp-turnwork details.sp-group')`;
const CALL = `${GROUP}.querySelector('details.sp-call[data-opens] > summary')`;
const centre = (el) => js(`(() => { const r = ${el}.getBoundingClientRect(); return [r.left + 12, r.top + r.height / 2]; })()`);
const ev = (type, [x, y], o = {}) => page.cdp('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1, ...o });
const press = async (p) => {
  await ev('mousePressed', p);
  await ev('mouseReleased', p);
};
// run shuts the turn and its work, rests the pointer where el lies for
// longer than the still time, opens it, and presses there wait ms later.
// acted is whether the fold el heads turned, ms how long after fold, the
// one that shows el, opened (stamped in the page) the page had taken the
// press, and same whether el is still the element it was.
async function run(name, el, open, { wait = 0, turnOpen = false, fold = TURN } = {}) {
  for (let i = 0; i < 4; i++) {
    // Out of the panel first: a fold that shuts with his keys in it moves
    // them, which the page holds.
    await h.blur();
    await js(`(() => { ${TURN}.open = false; for (const d of ${TURN}.querySelectorAll('details')) d.open = false; document.querySelector('#session .sp-scroll').scrollTop = 0; ${TURN}.open = ${turnOpen}; })()`);
    const at = await centre(el);
    await ev('mouseMoved', [at[0], 5]);
    await ev('mouseMoved', at);
    await sleep(900); // past the still time
    const shut = await js(`({ open: ${TURN}.open, shown: ${el}.checkVisibility() })`);
    await js(`(() => {
      __toasts.length = 0;
      window.__el = ${el};
      window.__opened = null;
      let was = ${fold}.open;
      window.__opens?.disconnect();
      window.__opens = new MutationObserver(() => {
        const is = ${fold}.open;
        if (is && !was) __opened = performance.now();
        was = is;
      });
      __opens.observe(document.getElementById('session'), { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
    })()`);
    await open(at);
    if (wait) await sleep(wait);
    const waits = await js(`slk.clickWaits(${at[0]}, ${at[1]})`);
    const was = await js(`(() => { const e = ${el}, d = document.elementFromPoint(${at[0]}, ${at[1]}); return { turn: ${TURN}.open, under: e.contains(d), fold: e.parentElement.open }; })()`);
    page.refusedPress('a click at once on what appeared under the pointer (the still rule under test)');
    await press(at);
    const ms = await js('Math.round(performance.now() - __opened)');
    await sleep(60);
    const out = { ms, waits, same: await js(`__el === ${el}`), ...(await js(`({ acted: ${el}.parentElement.open !== ${was.fold}, said: __toasts.join('|') })`)), shut, was };
    // The machine was slow: the still time had run by the press.
    if (wait || out.ms < 300) return out;
    console.log(`INFO ${name}: the press came ${out.ms} ms after, tried again`);
  }
  return { slow: true };
}
const byPage = () => js(`(${TURN}.open = true, 0)`);
const refused = (r) => r.was?.under && r.was.turn && !r.acted && r.said === SAID;

const opened = await run('page', WORK, byPage);
check('a fold the page opens under his resting pointer: a click at once on what it hid does nothing and says why', !opened.shut?.shown && refused(opened), opened);
const later = await run('later', WORK, byPage, { wait: 700 });
check('... and 700 ms after it opened the click acts', later.was?.under && later.acted && later.said === '', later);
const line = await run('line', LINE, byPage);
check('... and a click at once on the fold\'s own line, on screen all along, acts', line.shut?.shown && line.was?.under && line.acted && line.said === '', line);
const stopped = html.replace('data-fold="t0"', 'data-fold="t0" data-stopped="true" open');
const redrawn = await run('redraw', WORK, () => draw(stopped));
check('a fold slk\'s redraw opens under his resting pointer (its turn was stopped): the same', !redrawn.shut?.shown && refused(redrawn), redrawn);
await draw(html);
const anew = await run('new', WORK, () => draw(stopped.replace('<pre class="sp-outtext"> M main.go</pre>', '<pre class="sp-outtext"> M main.go\n M other.go</pre>')));
check('... and with what the fold holds changed in that redraw, so its lines are new elements: the same', !anew.shut?.shown && anew.same === false && refused(anew), anew);
await draw(html);
const hover = await run('hover', WORK, async (at) => {
  await js(`(addEventListener('mousemove', () => { ${TURN}.open = true; }, { once: true }), 0)`);
  await ev('mouseMoved', [at[0] + 1, at[1]]);
});
check('a fold the page opens as his pointer moves 1 px: the same', !hover.shut?.shown && refused(hover), hover);
const PLAIN = "document.querySelectorAll('#session .sp-scroll > .sp-text p')[3]";
const after = await run('after', WORK, async (at) => {
  await js(`(addEventListener('click', () => setTimeout(() => { ${TURN}.open = true; }, 30), { once: true, capture: true }), 0)`);
  await press(await centre(PLAIN));
  await h.until(() => js(`${TURN}.open`), 1000);
  await ev('mouseMoved', at);
});
check('a fold the page opens 30 ms after his click on plain text: the same', !after.shut?.shown && refused(after), after);
const held = await run('held', WORK, async (at) => {
  const p = await centre(PLAIN);
  await ev('mouseMoved', p);
  await ev('mousePressed', p);
  await sleep(1200);
  const from = await centre(PLAIN);
  await byPage();
  await ev('mouseReleased', from);
  await ev('mouseMoved', at);
});
check('a fold the page opens while he holds the button down on plain text: the same', !held.shut?.shown && refused(held), held);
const again = await run('again', WORK, async (at) => {
  await press(await centre(LINE));
  await sleep(300);
  await js(`(${TURN}.open = false, 0)`);
  await ev('mouseMoved', at);
  await h.frame(); // measured shut
  await byPage();
});
check('a fold his click opened, which the page shut and opened again: the same', !again.shut?.shown && refused(again), again);
const acts = (r) => !r.shut?.shown && r.was?.under && r.acted && r.said === '';
const by = (line) => async (at) => {
  await press(await centre(line));
  await ev('mouseMoved', at);
};
const own = await run('own', WORK, by(LINE));
check('a turn his own click opened: his click at once in it acts', own.waits === 0 && acts(own), own);
const inner = await run('inner', CALL, by(`${GROUP}.querySelector(':scope > summary')`), { turnOpen: true, fold: GROUP });
check('a row of the work his own click opened: his click at once in it acts', inner.waits === 0 && acts(inner), inner);
const key = await run('key', WORK, async () => {
  await page.asReader(`(slk.session.enter(), ${LINE}.focus({ preventScroll: true }))`);
  await page.key('o');
});
check('a turn his o opened: his click at once in it acts', key.waits === 0 && acts(key), key);
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: gate areas=hold-press
