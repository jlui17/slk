// still-shown: the time the page gives a change it made (page.js,
// whenShown), which the still rule reads, and a control shown again in
// place.
//
//   the markers   whenShown's markers under a burst of changes, on the
//               page in front and behind another tab: every stamp comes,
//               at its line's presentation + shownSlack; a marker that
//               never paints takes a newer one's time.
//   shown again   a button hidden and shown again where it was came now:
//               a press at once is refused ("The page moved. Click
//               again."), one after the still time acts, and that press
//               takes the refusal's words off the key line.
//   no element timing
//               where 'element' entries are not to be had the page puts
//               no marker in, and a change's stamp still comes, by
//               frames.
//
// Invented content, the stub of layers/setup.mjs.
import { check, page, reset } from './holdwalk/table.mjs';
import { js, until } from './layers/setup.mjs';
import { done, sleep, windowAway } from './lib.mjs';

const f1 = (x) => Math.round(x * 10) / 10;
await reset();

// ---------- The markers ----------
// whenShown's markers (page.js): BURST changes, each a line of its own
// (element timing) in a task of its own, about four to a frame, each
// calling whenShown; once on the page in front, once on the page behind
// another tab. Every stamp comes; none is before the presentation of its
// line, nor more than shownSlack and the 4 ms grain after it; the
// markers in the page are never more than the bound (in front, one for
// each change still waiting for its stamp and the new one; behind, one
// for all); and none is left once the entries came. Then a marker that
// never paints (taken out in the task that put it in): its stamp comes
// by the next change's, from a newer marker, never before its own line's
// presentation.
const BURST = 40;
const GRAIN = 4; // ms: Chrome gives presentationTime in whole 4 ms
await js(`(() => {
  window.__ml = {};
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.identifier.startsWith('ml-')) window.__ml[e.identifier] = e.presentationTime || e.renderTime; }).observe({ type: 'element', buffered: true });
  const box = document.createElement('div');
  box.id = 'ml-box';
  Object.assign(box.style, { position: 'fixed', right: '0px', bottom: '0px', width: '400px', height: '60px', pointerEvents: 'none', font: '10px/12px sans-serif', color: 'rgb(128,128,128)' });
  document.body.append(box);
  const line = (name, i) => {
    const p = document.createElement('p');
    p.setAttribute('elementtiming', name);
    p.textContent = name;
    Object.assign(p.style, { position: 'absolute', margin: '0', left: (i % 10) * 40 + 'px', top: Math.floor(i / 10) * 12 + 'px' });
    box.append(p);
  };
  // burst makes the changes: each in a task of a message channel, but on
  // the page in front every fourth in a frame's callbacks (the frame that
  // paints it), the next in a task after that frame. It says the most of
  // its markers (the newest in the page after each call) the page held at
  // once, and any change where they were more than the changes still
  // waiting for a stamp and the new one.
  window.__burst = (tag, n) => new Promise((done) => {
    const c = new MessageChannel();
    let i = 0;
    let most = 0;
    const over = [];
    const ours = new Set();
    window.__ms = {};
    const step = () => {
      const name = 'ml-' + tag + '-' + i;
      const waiting = Array.from({ length: i }, (_, j) => 'ml-' + tag + '-' + j).filter((k) => !(k in window.__ms)).length;
      line(name, i);
      whenShown((t) => { window.__ms[name] = t; });
      ours.add([...document.querySelectorAll('.shown-mark')].pop());
      const marks = [...ours].filter((m) => m.isConnected).length;
      most = Math.max(most, marks);
      if (marks > waiting + 1) over.push({ change: i, marks, waiting });
      if (++i >= n) return done({ most, over, hidden: document.visibilityState === 'hidden' });
      if (i % 4 || document.visibilityState === 'hidden') c.port2.postMessage(0);
      else requestAnimationFrame(step);
    };
    c.port1.onmessage = step;
    c.port2.postMessage(0);
  });
  return 0;
})()`);
const burstRows = async (tag) => {
  await until(() => js(`Object.keys(window.__ms).length >= ${BURST} && Object.keys(window.__ml).filter((k) => k.startsWith('ml-${tag}-')).length >= ${BURST}`), 5000);
  return js(`Object.keys(window.__ms).map((k) => ({ name: k, stamp: window.__ms[k], shown: window.__ml[k] ?? null }))`);
};
{
  const out = {};
  await until(() => js("document.querySelectorAll('.shown-mark').length === 0"), 3000);
  const front = await js(`window.__burst('front', ${BURST})`);
  out.front = { most: front.most, over: front.over, rows: await burstRows('front') };
  let behind = null;
  for (let tries = 0; tries < 3 && !behind?.hidden; tries++) {
    await until(() => js("document.querySelectorAll('.shown-mark').length === 0"), 3000);
    try {
      behind = (await windowAway(page, js, () => js(`window.__burst('behind-${tries}', ${BURST})`))).seen;
    } catch (e) {
      behind = { hidden: false, error: String(e).slice(0, 200) };
      console.log('INFO the markers: a try behind another tab missed its moment:', behind.error);
    }
    if (behind.hidden) out.behind = { most: behind.most, rows: await burstRows(`behind-${tries}`) };
  }
  await sleep(500);
  out.left = await js("document.querySelectorAll('.shown-mark').length");
  const slack = await js('shownSlack');
  const judge = (rows) => rows.filter((r) => r.stamp == null || r.shown == null || r.stamp - slack < r.shown || r.stamp - slack > r.shown + GRAIN).map((r) => ({ ...r, gap: r.stamp == null || r.shown == null ? null : f1(r.stamp - r.shown) }));
  const bad = { front: out.front ? judge(out.front.rows) : 'none', behind: out.behind ? judge(out.behind.rows) : 'the page was never behind another tab' };
  console.log('INFO the markers:', JSON.stringify({ frontMost: out.front?.most, behindMost: out.behind?.most, left: out.left, frontGaps: out.front?.rows.map((r) => f1(r.stamp - r.shown)), behindGaps: out.behind?.rows.map((r) => f1(r.stamp - r.shown)) }));
  check(`whenShown's markers: ${BURST} changes in tasks of their own and in frames' callbacks, on the page in front and behind another tab: every stamp comes, at its line's presentation + shownSlack (within the ${GRAIN} ms grain); in front never more markers than the changes still waiting and the new one, behind one for all; none is left`, Array.isArray(bad.front) && !bad.front.length && Array.isArray(bad.behind) && !bad.behind.length && out.behind.most <= 1 && !out.front.over.length && out.left === 0, { ...bad, frontMost: out.front?.most, frontOver: out.front?.over, behindMost: out.behind?.most, left: out.left });

  // A marker that never paints: a change, its marker taken out in the
  // same task; a frame later another change, with a marker of its own.
  const r = await js(`new Promise((done) => {
    const box = document.getElementById('ml-box');
    const got = {};
    const change = (name) => {
      const p = document.createElement('p');
      p.setAttribute('elementtiming', name);
      p.textContent = name;
      Object.assign(p.style, { position: 'absolute', margin: '0', left: '0px', top: '48px' });
      box.append(p);
      whenShown((t) => { got[name] = t; });
    };
    setTimeout(() => {
      change('ml-gone-0');
      [...document.querySelectorAll('.shown-mark')].pop().remove();
      requestAnimationFrame(() => setTimeout(() => change('ml-gone-1'), 0));
    }, 0);
    const end = performance.now() + 3000;
    const wait = () => (Object.keys(got).length === 2 || performance.now() > end ? done(got) : setTimeout(wait, 20));
    wait();
  })`);
  await until(() => js("window.__ml['ml-gone-0'] != null"), 3000);
  const gone = { stamp: r['ml-gone-0'] ?? null, next: r['ml-gone-1'] ?? null, shown: await js("window.__ml['ml-gone-0'] ?? null") };
  console.log('INFO a marker that never paints:', JSON.stringify(gone));
  check("a marker that never paints: its change's stamp comes by the next change's, never before its own line's presentation + shownSlack", gone.stamp != null && gone.next != null && gone.stamp <= gone.next && gone.shown != null && gone.stamp - slack >= gone.shown, gone);
}

// ---------- A control shown again in place ----------
// A button in view longer than the still time, hidden (display: none)
// while the page measures, then shown again where it was: it came now,
// as one drawn anew does (page.js, measure). A press at once is refused
// and its click never runs; one after the still time acts. Its times are
// read on the page's clock, from the moment it showed again (since, sent):
// the still time left is all of it but what passed since then, however
// long this check's round trips took, and a round whose press went out
// past the still time (the machine busy) runs again.
{
  const shownAgain = async (waitMs) => {
    // As the reader's own acts (a key that shows a panel).
    await page.asReader("(() => { document.getElementById('probe-again')?.remove(); const b = document.createElement('button'); b.id = 'probe-again'; b.type = 'button'; b.textContent = 'Again'; b.style.cssText = 'position:fixed;left:700px;top:420px;width:120px;height:40px;z-index:99'; b.addEventListener('click', () => (window.__againClicks = (window.__againClicks || 0) + 1)); document.body.append(b); window.__againClicks = 0; return 0; })()");
    await sleep(700);
    await page.asReader("(document.getElementById('probe-again').style.display = 'none', 0)");
    await sleep(200);
    await page.asReader("(document.getElementById('probe-again').style.display = '', window.__againAt = performance.now(), 0)");
    await sleep(50);
    const [waits, since] = await js('[slk.clickWaits(760, 440), performance.now() - window.__againAt]');
    await js("(document.querySelectorAll('#keyline .toast').forEach((t) => (t.hidden = true)), 0)");
    await sleep(waitMs);
    if (waitMs < 400) page.refusedPress('a press on a control shown again in place, inside the still time');
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 760, y: 440 });
    await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: 760, y: 440, button: 'left', clickCount: 1 });
    // The press reached the page before this read.
    const sent = await js('performance.now() - window.__againAt');
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 760, y: 440, button: 'left', clickCount: 1 });
    await sleep(200);
    const r = { waitMs, waits, since, sent, clicks: await js('window.__againClicks'), toast: await js("[...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.textContent).join('|')") };
    await page.asReader("(document.getElementById('probe-again')?.remove(), 0)");
    return r;
  };
  let soon;
  for (let tries = 0; tries < 3 && !(soon?.sent < 380); tries++) soon = await shownAgain(0);
  check('a button hidden and shown again in place, pressed at once: refused ("The page moved. Click again."), its click does not run', soon.sent < 380 && soon.waits > 0 && soon.waits >= 400 - soon.since - 1 && soon.clicks === 0 && /The page moved/.test(soon.toast), soon);
  const later = await shownAgain(600);
  check('the same, pressed after the still time: its click runs', later.clicks === 1, later);

  // The refusal's words go with the press that acts. The key line keeps
  // a word 4 s (toasts.js): left to that, "Click again." stood beside a
  // button he had clicked again, and that had worked. The button is
  // shown again in place and pressed at once (refused), then pressed
  // again once it has held still; what the key line says is read in the
  // press's own frame and 200 ms later, and a click on no control is no
  // press that acts: it leaves the words.
  const said = "[...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.textContent).join('|')";
  const press = async (x, y) => {
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  };
  const clickedAgain = async (on) => {
    await page.asReader("(() => { document.getElementById('probe-again')?.remove(); const b = document.createElement('button'); b.id = 'probe-again'; b.type = 'button'; b.textContent = 'Again'; b.style.cssText = 'position:fixed;left:700px;top:420px;width:120px;height:40px;z-index:99'; b.addEventListener('click', () => { window.__againClicks++; window.__againSaid = " + said + "; }); window.__againClicks = 0; window.__againSaid = null; document.body.append(b); return 0; })()");
    await page.untilClickActs([760, 440]);
    await page.asReader("(document.getElementById('probe-again').style.display = 'none', 0)");
    await sleep(200);
    await page.asReader("(document.getElementById('probe-again').style.display = '', 0)");
    await sleep(50);
    await js("(document.querySelectorAll('#keyline .toast').forEach((t) => (t.hidden = true)), 0)");
    page.refusedPress('a press on a control shown again in place, inside the still time');
    await press(760, 440);
    const refusedAt = await js('performance.now()');
    await sleep(100);
    const refused = { clicks: await js('window.__againClicks'), says: await js(said) };
    await page.untilClickActs([760, 440]);
    // on: the button, or a place where no control stands.
    await press(...on);
    const [inClick, sinceRefusal] = await js('[window.__againSaid, performance.now() - ' + refusedAt + ']');
    await sleep(200);
    const r = { refused, clicks: await js('window.__againClicks'), saysInTheClick: inClick, saysAfter: await js(said), msSinceTheRefusal: Math.round(sinceRefusal) };
    await page.asReader("(document.getElementById('probe-again')?.remove(), 0)");
    return r;
  };
  const acted = await clickedAgain([760, 440]);
  check('a refused press says "The page moved. Click again." in the key line, and the same press again, once it acts, takes the words away: they are gone when its click runs, well inside the 4 s the key line keeps a word',
    acted.refused.clicks === 0 && /The page moved\. Click again\./.test(acted.refused.says) && acted.clicks === 1 && acted.saysInTheClick === '' && acted.saysAfter === '' && acted.msSinceTheRefusal < 3000, acted);
  const missed = await clickedAgain([760, 520]);
  check('a click on no control after a refused press acts on nothing and leaves the words: he has not clicked the button again',
    missed.refused.clicks === 0 && missed.clicks === 0 && /The page moved\. Click again\./.test(missed.saysAfter) && missed.msSinceTheRefusal < 3000, missed);
}

// ---------- A browser with no element timing ----------
// Where 'element' entries are not to be had, whenShown keeps three frames
// deep and shownSlack (page.js): the page loads again without them, puts
// no marker in, and a change's stamp still comes, after the change.
{
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', {
    source: `Object.defineProperty(PerformanceObserver, 'supportedEntryTypes', { value: Object.freeze(PerformanceObserver.supportedEntryTypes.filter((t) => t !== 'element')) });
      new MutationObserver((l) => { if (l.some((m) => [...m.addedNodes].some((n) => n.classList?.contains('shown-mark')))) window.__marked = true; }).observe(document, { childList: true, subtree: true });`,
  });
  await page.reload();
  await sleep(150);
  await reset();
  const got = await js('new Promise((done) => { const t0 = performance.now(); whenShown((t) => done({ t0, stamp: t, cameAt: performance.now() })); setTimeout(() => done(null), 3000); })');
  const marked = await js('!!window.__marked');
  console.log('INFO with no element timing:', JSON.stringify({ got, marked }));
  check("in a browser with no element timing, the page puts no marker in and a change's stamp comes by frames, after the change", !!got && got.stamp >= got.t0 && !marked, { got, marked });
}
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: gate areas=hold-press
