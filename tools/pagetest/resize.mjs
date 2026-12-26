// resize: the t3 look's dividers (resize.js; docs/fork.md, "Dividers the
// reader drags"), driven with real pointer and key events. The pinned
// sidebar's edge drags wider and narrower between 208 px and the window
// less 640 px, closes when dragged under 52 px, and opens again at
// 256 px from the rail's button (refused within the still time of its
// coming, then acting) and from Ctrl+B in the thread view and Ctrl+. in
// any; a double click gives the default back; Ctrl+, and Ctrl+. step it.
// The Claude Code panel's edge drags between 360 px and the column less
// 420 px, and a double click gives today's share back. The widths are
// kept in cookies across a reload and show at their width from the
// first frame the sidebar and the panel show; a kept width wider than
// the window allows is narrowed, not forgotten. The still rule after a
// drag, the drag's own pointer (captured: no hover, no click, no
// selection), Esc, a release outside the window or never seen, the
// sidebar's keys while it is closed, the key line fitted again for its
// room after each change of width, the scroll place through a drag,
// the narrow layout, full screen and the slk look. It reports the frame
// time while dragging with a long thread and a long session open. Run on
// lib.mjs's stub and headless Chrome; every name is invented.
//
//   node tools/pagetest/resize.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, fixture } from './lib.mjs';

const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const fx = (st, n) => read('session', st, `${n}.html`);
const OPEN = quiet('thread-state').match(/data-thread="([^"]*)"/)[1];
const OTHER = 'C12/1765200002.000100'; // a pinned row that is not the open thread
const THEMES = JSON.parse(read('themes', 'answer.json'));
// The open thread: quiet's, with 30 more replies so it scrolls.
const filler = (i) => `<article class="msg" id="m-${1796836000 + i * 60}.000100"><time class="time" title="Today">9:${String(10 + i).padStart(2, '0')}<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">${i % 2 ? 'Rowan Ashby' : 'Owen Pike'}</span></div><div class="body"><p>Note ${i} on the receipt layout: the footer prints the dock number and the bike's tag twice when the paper runs low, and the kiosk at the ferry stop prints it three times.</p></div></div></article>`;
const longThread = (() => {
  const h = quiet('thread');
  const at = h.indexOf('<article class="msg" id="m-1796838480.000100"');
  return h.slice(0, at) + Array.from({ length: 30 }, (_, i) => filler(i)).join('') + h.slice(at);
})();

const state = { session: true, outcomes: [] };
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel', 'channel-box'].map((n) => [n, () => read('merged', 'thread', `${n}.html`)])),
  head: () => quiet('head'),
  thread: () => longThread,
  box: () => quiet('box'),
  pinned: () => fx('long', 'pinned'),
  'thread-state': () => fx('long', 'thread-state'),
  session: () => (state.session ? fx('long', 'session') : ''),
  outcomes: () => '<div>' + state.outcomes.map(([id, st]) => `<i data-id="${id}" data-state="${st}"></i>`).join('') + '</div>',
};
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
    state.outcomes.push([b.id, 'done']);
    s.push('outcomes');
  },
  other(name, req, res) {
    if (req.method !== 'GET' || name !== 'themes') return false;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(THEMES));
    return true;
  },
});

const page = await browser({ width: 1440, height: 900 });
const { js } = page;
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
// Every frame from the first script on: the sidebar's and the panel's
// widths, while they show (null while not).
await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `window.__frames = []; (() => { const w = (id) => { const e = document.getElementById(id); return e && e.getClientRects().length ? Math.round(e.getBoundingClientRect().width) : null; }; const tick = () => { window.__frames.push([w('pinned'), w('session')]); if (window.__frames.length < 600) requestAnimationFrame(tick); }; requestAnimationFrame(tick); })();` });

const box = (sel) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map((v) => Math.round(v * 10) / 10); })()`);
const width = async (sel) => {
  const b = await box(sel);
  return b && Math.round(b[2] - b[0]);
};
const cookies = () => js("Object.fromEntries(document.cookie.split('; ').filter((c) => c.startsWith('slk.page.')).map((c) => c.split('=')))");
const posts = (from) => s.posts.slice(from).map((p) => ({ type: p.type, at: `${p.channel || ''}/${p.thread || ''}` }));
const near = (a, b, d = 1.5) => a !== null && b !== null && Math.abs(a - b) <= d;

// fresh loads the page with no kept widths, in view, at width.
async function fresh(view = 'thread', w = 1440, { keep = false, session = true } = {}) {
  state.session = session;
  if (!keep) await page.cdp('Network.clearBrowserCookies');
  s.push(...Object.keys(parts));
  await page.size(w, 900);
  await page.open(s.url);
  await until(() => js("!!document.querySelector('#thread article.msg') && !!document.querySelector('#pinned .pn-row')"));
  if (view) await page.asReader(`slk.pinned.view(${JSON.stringify(view)})`);
  await page.asReader('(slk.pinnedList.leave(), slk.session?.leave(), slk.list.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)');
  if (session && view === 'thread') await until(() => js("frameEl.classList.contains('session-open')"));
  await js('(window.__toasts = [], (() => { const own = slk.toast; slk.toast = (t, k) => (window.__toasts.push(String(t)), own(t, k)); })(), 1)');
  await sleep(200);
}
const toasted = () => js('window.__toasts');

// drag presses at x0, y, moves to x1 in steps (with the button down)
// and lets go there: up, or none (no release reaches the page). With
// esc, Escape comes before the release.
async function drag(x0, y, x1, { steps = 8, release = 'up', esc = false, y1 = y, during = null } = {}) {
  await page.mouse(x0, y);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: x0, y, button: 'left', buttons: 1, clickCount: 1 });
  for (let i = 1; i <= steps; i++) {
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x0 + ((x1 - x0) * i) / steps, y: y + ((y1 - y) * i) / steps, button: 'left', buttons: 1 });
    await sleep(20);
  }
  await sleep(40);
  const mid = during ? await during() : null;
  if (esc) await page.key('Escape', { unseen: true });
  if (release === 'up') await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x1, y: y1, button: 'left', buttons: 0, clickCount: 1 });
  await page.ended();
  return mid;
}
// movedAt waits until the page shows the last move of the control at x,
// y, and gives the page's own time for it (slk.movedAt): the time its
// still time counts from. A click a row means for just after a drag
// names its time from it. NaN: no stamp came in 3 s.
const movedAt = async (x, y) =>
  (await js(`new Promise((done) => {
    const end = performance.now() + 3000;
    const look = () => {
      slk.clickWaits(${x}, ${y});
      const at = slk.movedAt(slk.acting(document.elementFromPoint(${x}, ${y})));
      if (Number.isFinite(at)) return done(at);
      if (performance.now() > end) return done(null);
      setTimeout(look, 10);
    };
    look();
  })`)) ?? NaN;
const sideEdge = async () => (await box('#pinned'))[2];
const panelEdge = async () => (await box('#session'))[0];
async function dblclick(x, y) {
  await page.mouse(x, y);
  for (const n of [1, 2]) {
    await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: n });
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: n });
  }
  await page.ended();
  await sleep(100);
}

// section runs one scenario: one that throws (a part missing that it
// drives) fails there, and the next runs.
async function section(name, fn) {
  try {
    await fn();
  } catch (e) {
    check(`${name}: runs to its end`, false, String(e?.message || e).slice(0, 300));
  }
}

// ---------- The sidebar's divider ----------

await section("the sidebar's divider and its closing", async () => {
  await fresh();
  await page.timedPresses();
  const def = await width('#pinned');
  const hit = await js('(() => { const e = document.elementFromPoint(256, 450); return e?.className || ""; })()');
  const sep = await js("(() => { const d = document.querySelector('.rz-pinned'); return d && { role: d.getAttribute('role'), orientation: d.getAttribute('aria-orientation'), label: d.getAttribute('aria-label') }; })()");
  check('t3 thread view at 1440: the sidebar is 256 px by default and its edge is a separator for assistive tech, hit at the edge', def === 256 && /\brz-pinned\b/.test(hit) && sep?.role === 'separator' && sep.orientation === 'vertical' && !!sep.label, { def, hit, sep });
  await page.mouse(256, 450);
  await sleep(300); // the hover line's delay (0.25 s), for the shot
  await page.shot('resize-hover-1440.png');
  await drag(256, 450, 356);
  const wider = await width('#pinned');
  const sepNow = await js("[...document.querySelectorAll('.rz-pinned')].map((d) => [d.getAttribute('aria-valuenow'), d.getAttribute('aria-valuemin'), d.getAttribute('aria-valuemax')])[0]");
  const mainAfter = await box('#col-main');
  check('a drag of the sidebar\'s edge 100 px right makes it 356 px; the thread\'s column starts at its edge; aria says 356 of 208 to 800', wider === 356 && near(mainAfter[0], 356) && JSON.stringify(sepNow) === JSON.stringify(['356', '208', '800']), { wider, mainAfter, sepNow });
  await page.shot('resize-sidebar-wide-1440.png');
  await drag(356, 450, 280);
  check('a drag back left makes it 280 px, kept in a cookie', (await width('#pinned')) === 280 && (await cookies())['slk.page.pinned-width'] === '280', { w: await width('#pinned'), c: await cookies() });
  await drag(280, 450, 120);
  const atMin = await width('#pinned');
  check('dragged to 120 px (over a quarter of the minimum) it stops at 208 px and stays open', atMin === 208 && !(await js("frameEl.classList.contains('pinned-closed')")), { atMin });
  await page.shot('resize-sidebar-narrow-1440.png');
  await drag(208, 450, 1300);
  check('dragged to 1300 px it stops at the window less 640 px: 800 px', (await width('#pinned')) === 800, await width('#pinned'));
  const beforeDbl = await width('#pinned');
  await dblclick(800, 450);
  check('a double click on the edge (at 800 px) gives the default 256 px back and forgets the kept width', beforeDbl === 800 && (await width('#pinned')) === 256 && !(await cookies())['slk.page.pinned-width'], { beforeDbl, w: await width('#pinned'), c: await cookies() });

  // ---------- Snapping shut, and the rail ----------

  const n0 = s.posts.length;
  const closing = await drag(256, 450, 16, { steps: 10, y1: 26, during: () => js("frameEl.classList.contains('pinned-closing')") });
  const shut = { closed: await js("frameEl.classList.contains('pinned-closed')"), pinned: await box('#pinned'), rail: await box('.rz-rail'), open: await box('.rz-open'), divider: await box('.rz-pinned'), main: await box('#col-main'), c: await cookies() };
  check('dragged under 52 px the sidebar fades while held, and closes when let go: no sidebar, no divider, a 32 px rail with an Open button, the thread\'s column from the rail; kept closed, its width forgotten', closing && shut.closed && !shut.pinned && !shut.divider && !!shut.rail && shut.rail[2] - shut.rail[0] === 32 && !!shut.open && near(shut.main[0], 32) && shut.c['slk.page.pinned-closed'] === '1' && !shut.c['slk.page.pinned-width'], { closing, ...shut });
  const opener = await js("(() => { const b = document.querySelector('.rz-open'); return { label: b.getAttribute('aria-label'), title: b.title, tag: b.tagName }; })()");
  check('the Open button is a button with a label and a tooltip that names its key', opener.tag === 'BUTTON' && opener.label === 'Open the sidebar' && /Ctrl\+\./.test(opener.title), opener);
  // The button came under the pointer the drag let go at: a click on it
  // 60 ms after is refused; once it has been still, it opens.
  const [ox, oy] = [Math.round((shut.open[0] + shut.open[2]) / 2), Math.round((shut.open[1] + shut.open[3]) / 2)];
  page.refusedPress('a click on the Open button the moment it came', { at: (await movedAt(ox, oy)) + 60 });
  await page.mouse(ox, oy, true);
  const still = await js("frameEl.classList.contains('pinned-closed')");
  const said = await toasted();
  check('a click on the Open button 60 ms after it came under the pointer is refused: the sidebar stays closed, and the page says it moved', still && said.includes('The page moved. Click again.'), { still, said });
  const waited = await page.untilClickActs([ox, oy]);
  await page.mouse(ox, oy, true);
  await sleep(100);
  check(`once it held still (${Math.round(waited.waited)} ms more), a click opens the sidebar at the default 256 px; no action went to slk`, (await width('#pinned')) === 256 && !(await js("frameEl.classList.contains('pinned-closed')")) && s.posts.length === n0, { w: await width('#pinned'), posts: posts(n0) });

  // Ctrl+B in the thread view, Ctrl+. and Ctrl+, anywhere.
  await drag(256, 450, 400);
  await page.key('b', { ctrl: true });
  const byKey = await js("frameEl.classList.contains('pinned-closed')");
  await page.shot('resize-closed-1440.png');
  await page.key('b', { ctrl: true });
  check('Ctrl+B in the thread view closes the sidebar, and again opens it at the default 256 px (not the 400 px it had)', byKey && (await width('#pinned')) === 256, { byKey, w: await width('#pinned') });
  await page.asReader("slk.pinned.view('slack')");
  await sleep(150);
  const listShown = !!(await box('#list'));
  await page.key('b', { ctrl: true });
  const slackB = { list: await box('#list'), pinned: await width('#pinned') };
  await page.key('b', { ctrl: true });
  check('in the Slack view Ctrl+B still hides and shows the channel list, the sidebar untouched', listShown && !slackB.list && slackB.pinned === 256 && !!(await box('#list')), slackB);
  await page.key('.', { ctrl: true });
  const stepped = await width('#pinned');
  for (let i = 0; i < 2; i++) await page.key(',', { ctrl: true });
  const stepped2 = await width('#pinned');
  await page.key(',', { ctrl: true });
  const atMinKey = await width('#pinned');
  await page.key(',', { ctrl: true });
  const closedKey = await js("frameEl.classList.contains('pinned-closed')");
  await page.key('.', { ctrl: true });
  check('Ctrl+. widens the sidebar by 32 px, Ctrl+, narrows it to 208 px and then closes it, and Ctrl+. opens a closed one at 256 px (Slack view)', stepped === 288 && stepped2 === 224 && atMinKey === 208 && closedKey && (await width('#pinned')) === 256, { stepped, stepped2, atMinKey, closedKey, w: await width('#pinned') });
});

// ---------- The panel's divider ----------

await section("the panel's divider and the kept widths", async () => {
  await fresh();
  const pDef = await width('#session');
  const col = await width('#col-main');
  const pe = await panelEdge();
  const pHit = await js(`(() => document.elementFromPoint(${pe}, 450)?.className || '')()`);
  check('the Claude Code panel is 44% of the thread\'s column by default (1440), its edge a separator, hit at the edge', near(pDef, col * 0.44, 2) && /\brz-session\b/.test(pHit), { pDef, col, pHit });
  await drag(pe, 450, pe - 200);
  const pWide = await width('#session');
  check('a drag of the panel\'s edge 200 px left makes the panel 200 px wider, kept in a cookie', near(pWide, pDef + 200, 2) && (await cookies())['slk.page.session-width'] === String(pWide), { pDef, pWide, c: await cookies() });
  await page.shot('resize-panel-wide-1440.png');
  await drag(await panelEdge(), 450, 300);
  const pMax = await width('#session');
  const thr = await width('#col-main > .colbody');
  check('dragged far left the panel stops where the thread keeps 420 px', near(thr, 420, 2) && near(pMax, col - 420, 2), { pMax, thr, col });
  await drag(await panelEdge(), 450, 1400);
  check('dragged far right the panel stops at 360 px', near(await width('#session'), 360, 1.5), await width('#session'));
  await page.shot('resize-panel-narrow-1440.png');
  const pBeforeDbl = await width('#session');
  await dblclick(await panelEdge(), 450);
  check('a double click on the panel\'s edge (at 360 px) gives the default share back and forgets the kept width', near(pBeforeDbl, 360, 1.5) && near(await width('#session'), pDef, 1) && !(await cookies())['slk.page.session-width'], { pBeforeDbl, w: await width('#session'), c: await cookies() });

  // ---------- Kept across a reload, from the first frame ----------

  await drag(256, 450, 340);
  await drag(await panelEdge(), 450, (await panelEdge()) - (500 - (await width('#session'))));
  const keptP = await width('#session');
  await fresh('thread', 1440, { keep: true });
  const frames = await js('window.__frames');
  const pinnedFrames = frames.map((f) => f[0]).filter((v) => v !== null);
  const sessionFrames = frames.map((f) => f[1]).filter((v) => v !== null);
  check('after a reload the sidebar shows at the kept 340 px in every frame it shows, from the first: no jump', pinnedFrames.length > 0 && pinnedFrames.every((v) => v === 340), { n: pinnedFrames.length, widths: [...new Set(pinnedFrames)] });
  check('after a reload the panel shows at the kept 500 px in every frame it shows, from the first: no jump', near(keptP, 500, 1.5) && sessionFrames.length > 0 && sessionFrames.every((v) => near(v, keptP, 1)), { keptP, widths: [...new Set(sessionFrames)] });
  // A narrower window narrows the kept width; a wider one gives it back.
  await drag(340, 450, 700);
  await page.size(1000, 900);
  const narrowed = await width('#pinned');
  const keptC = (await cookies())['slk.page.pinned-width'];
  await page.size(1440, 900);
  check('a kept 700 px sidebar in a 1000 px window is 360 px (the window less 640), the cookie still says 700, and back at 1440 it is 700 again', narrowed === 360 && keptC === '700' && (await width('#pinned')) === 700, { narrowed, keptC, back: await width('#pinned') });
});

// ---------- The still rule after a drag ----------

// The page is in the thread view (fresh), which is the t3 look's full
// screen (unpinned.js): the header's button turns it back to the Slack
// view.
await section('the still rule after a drag', async () => {
  await fresh();
  const view = () => js("frameEl.dataset.view || ''");
  const zoomBtn = await box('#head .zoom');
  await drag(256, 450, 336);
  const zb = await box('#head .zoom');
  const [zx, zy] = [Math.round((zb[0] + zb[2]) / 2), Math.round((zb[1] + zb[3]) / 2)];
  page.refusedPress('a click on the full-screen button the drag just moved', { at: (await movedAt(zx, zy)) + 60 });
  await page.mouse(zx, zy, true);
  const turnedEarly = (await view()) !== 'thread';
  const zSaid = await toasted();
  check("a click on the header's full-screen button 60 ms after the drag last moved it is refused, and the page says it moved", !sameBox(zoomBtn, zb) && !turnedEarly && zSaid.includes('The page moved. Click again.'), { zoomBtn, zb, turnedEarly, zSaid });
  await page.untilClickActs([zx, zy]);
  await page.mouse(zx, zy, true);
  check('once it held still, the same click acts: the thread view turns back to the Slack view', (await view()) === 'slack', { view: await view() });
  function sameBox(a, b) {
    return !!a && !!b && a.every((v, i) => Math.abs(v - b[i]) < 0.5);
  }
});

// During a drag: the divider holds the pointer, nothing is hovered or
// selected, and the release clicks nothing under it.
await section("the drag's own pointer", async () => {
  await fresh();
  const n1 = s.posts.length;
  const row = await box(`#pinned .pn-row[data-key="${OTHER}"]`);
  const ry = Math.round((row[1] + row[3]) / 2);
  const mid = await drag(256, ry, 90, {
    during: () => js(`(() => { const d = document.querySelector('.rz-pinned'); const hov = [...document.querySelectorAll(':hover')].pop(); return { captured: [...Array(4).keys()].some((i) => d.hasPointerCapture(i)), hovered: hov?.className || '', resizing: document.documentElement.hasAttribute('data-resizing'), cursor: getComputedStyle(document.elementFromPoint(90, ${ry})).cursor }; })()`),
  });
  const afterRelease = { posts: posts(n1), open: await js("document.querySelector('#thread > .msgs')?.dataset.thread"), sel: await js('String(getSelection())'), resizing: await js("document.documentElement.hasAttribute('data-resizing')") };
  check('during a drag the divider holds the pointer, the row under it is not hovered, the page shows the resize cursor', mid.captured && /\brz-pinned\b/.test(mid.hovered) && mid.resizing && mid.cursor === 'col-resize', mid);
  check('let go over a pinned row (the sidebar held at 208 px), the release opens nothing and sends slk nothing; no text is selected; the drag is over', afterRelease.posts.length === 0 && afterRelease.open === OPEN && afterRelease.sel === '' && !afterRelease.resizing, afterRelease);
  // Across the thread's text, wider than the window allows.
  const n2 = s.posts.length;
  await drag(208, 300, 1100, { steps: 12 });
  check('a drag across the thread\'s text and let go over it selects nothing and sends nothing', (await js('String(getSelection())')) === '' && s.posts.length === n2 && (await width('#pinned')) === 800, { sel: await js('String(getSelection())'), posts: posts(n2) });
});

// Esc puts the width back and does nothing else; a release outside
// the window, or one the page never gets, ends the drag.
await section('Esc and a lost release', async () => {
  await fresh();
  const escMid = await drag(256, 450, 420, { esc: true, during: () => width('#pinned') });
  check('Esc during a drag puts the width back (256 px after 420 px while held), keeps nothing, and does not move the keyboard to the sidebar', escMid === 420 && (await width('#pinned')) === 256 && !(await cookies())['slk.page.pinned-width'] && !(await js('slk.pinnedList.active()')) && !(await js("document.documentElement.hasAttribute('data-resizing')")), { escMid, w: await width('#pinned'), c: await cookies() });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 600, y: 450, button: 'none', buttons: 0 });
  check('after Esc, moving the mouse with the button let go moves nothing', escMid === 420 && (await width('#pinned')) === 256, { escMid, w: await width('#pinned') });
  await drag(256, 450, 1500);
  const outside = await width('#pinned');
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 500, y: 450, button: 'none', buttons: 0 });
  check('let go outside the window, the drag ends at 800 px and a later move moves nothing', outside === 800 && (await width('#pinned')) === 800 && !(await js("document.documentElement.hasAttribute('data-resizing')")), { outside, after: await width('#pinned') });
  await drag(800, 450, 500, { release: 'none' });
  const lost = await js("document.documentElement.hasAttribute('data-resizing')");
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 300, y: 450, button: 'none', buttons: 0 });
  await sleep(100);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 320, y: 450, button: 'none', buttons: 0 });
  await sleep(100);
  check('a release the page never got: the next move with no button down ends the drag at the width it showed (500 px), kept', lost && !(await js("document.documentElement.hasAttribute('data-resizing')")) && (await width('#pinned')) === 500 && (await cookies())['slk.page.pinned-width'] === '500', { lost, w: await width('#pinned'), c: await cookies() });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 320, y: 450, button: 'left', buttons: 0, clickCount: 1 });
});

// ---------- The sidebar's keys while it is closed ----------

await section("the sidebar's keys while closed", async () => {
  await fresh();
  await page.asReader(`slk.pinnedList.enter(${JSON.stringify(OTHER)})`);
  const n3 = s.posts.length;
  await page.key('e');
  const settledOpen = posts(n3);
  await fresh();
  await page.asReader(`slk.pinnedList.enter(${JSON.stringify(OTHER)})`);
  const inSide = await js('slk.pinnedList.active()');
  await page.key('b', { ctrl: true });
  const moved = { active: await js('slk.pinnedList.active()'), col: await js('slk.col?.id') };
  const n4 = s.posts.length;
  await js('(window.__toasts = [], 1)');
  let byW = null;
  for (const k of ['e', 'w', 'f', 'T', 'Enter']) {
    await page.key(k);
    await sleep(150);
    // w is the open thread's Snooze: its menu opens under the header's
    // button, for the open thread, though the sidebar is closed.
    if (k === 'w') {
      byW = await js(`(() => { const m = document.querySelector('.pn-menu[data-menu="snooze"]'), c = document.querySelector('#head .ts-controls [data-action="snooze"]'); if (!m || m.hidden || !c) return null; const r = m.getBoundingClientRect(), b = c.getBoundingClientRect(); return { items: m.querySelectorAll('.pn-si').length, under: r.top >= b.bottom && r.top - b.bottom < 12 && r.right > b.left && r.left < b.right, closed: frameEl.classList.contains('pinned-closed') }; })()`);
      await page.shot('resize-closed-snooze-menu-1440.png');
      const n5 = s.posts.length;
      await page.key('Enter');
      await sleep(150);
      if (byW) byW.sent = posts(n5);
    }
    await page.key('Escape');
  }
  const toasts = await js('window.__toasts');
  const deadPosts = posts(n4);
  const menus = await js("[...document.querySelectorAll('.pn-menu')].filter((m) => !m.hidden).length");
  check('control: with the sidebar open, e on another pinned row settles that row', inSide && settledOpen.some((p) => p.at === OTHER), settledOpen);
  check('Ctrl+B with the keyboard in the sidebar closes it and puts the keyboard on the open thread', moved.active === false && moved.col === 'thread', moved);
  check('with the sidebar closed, e, w, f, T and Enter act on no row of it: nothing names the row the keyboard was on, no sidebar menu opens', !deadPosts.some((p) => p.at === OTHER) && menus === 0, { deadPosts, menus });
  check('w on the open thread with the sidebar closed opens the snooze menu under the header\'s Snooze, refuses nothing, and Enter on its first item snoozes the open thread',
    byW?.items > 0 && byW.under && byW.closed && byW.sent?.length === 1 && byW.sent[0].type === 'snooze-thread' && byW.sent[0].at === OPEN && !toasts.some((t) => /snooze menu|sidebar/i.test(t)), { byW, toasts });
  check('h from the thread does not reach a closed sidebar', await (async () => {
    await page.key('h');
    return !(await js('slk.pinnedList.active()'));
  })(), {});
});

// ---------- The scroll place through a drag ----------

const stream = () => js(`(() => { const s = document.getElementById('stream'); const r = s.getBoundingClientRect(); const first = [...s.querySelectorAll('article.msg')].find((m) => { const b = m.getBoundingClientRect(); return b.top >= r.top && b.bottom <= r.bottom; }); return { gap: Math.round(s.scrollHeight - s.scrollTop - s.clientHeight), first: first?.id || '' }; })()`);
const inView = (id) => js(`(() => { const s = document.getElementById('stream').getBoundingClientRect(); const m = document.getElementById(${JSON.stringify(id)})?.getBoundingClientRect(); return !!m && m.bottom > s.top && m.top < s.bottom; })()`);
// ---------- The key line through a change of width ----------

// keyLine reads the key line: the hints it shows, those cut by the
// line's end, and the hints a draw of the line makes for the room it
// has now (slk.keyline). The line is right when it shows what that draw
// makes and none is cut.
const keyLine = () => js(`(() => {
  const hints = document.getElementById('hints');
  const says = () => [...hints.children].map((h) => h.textContent);
  const end = hints.getBoundingClientRect().right;
  const shown = says();
  const cut = [...hints.children].filter((h) => h.getBoundingClientRect().right > end + 1).map((h) => h.textContent);
  slk.keyline();
  return { shown, cut, drawn: says(), room: Math.round(hints.clientWidth) };
})()`);
const fitted = (k) => !k.cut.length && k.shown.length > 0 && k.shown.join('|') === k.drawn.join('|');
await section('the key line through a change of width', async () => {
  await fresh();
  // A toast draws the line again when it shows and when it goes: the
  // rows start once the one slk says at the start (a theme file
  // skipped) is gone, so only the change of width is judged.
  await sleep(600);
  await until(() => js("!document.querySelector('#keyline .toast:not([hidden])')"), 8000);
  const rest = await keyLine();
  await drag(256, 450, 356);
  const wider = await keyLine();
  check('after a drag of the sidebar\'s edge 100 px right, every hint of the key line is whole and the line shows what a draw makes for its room', fitted(wider) && wider.room < rest.room, { rest, wider });
  await drag(356, 450, 1300);
  const widest = await keyLine();
  check('with the sidebar dragged to its widest (the line at its narrowest), every hint is whole: the ones with no room are gone', fitted(widest) && widest.shown.length < rest.shown.length, { rest: rest.shown, widest });
  await drag(await sideEdge(), 450, 120);
  const narrow = await keyLine();
  check('dragged back to its narrowest, the hints that have room again are back', fitted(narrow) && narrow.shown.length > widest.shown.length, { widest: widest.shown, narrow });
  await page.key('.', { ctrl: true });
  await page.key('.', { ctrl: true });
  const stepped = await keyLine();
  check('after Ctrl+. twice (64 px wider), the same', fitted(stepped) && stepped.room < narrow.room, { narrow, stepped });
  await drag(await panelEdge(), 450, 300);
  const panelWide = await keyLine();
  check('after a drag of the Claude Code panel\'s edge to its widest, the same', fitted(panelWide), panelWide);
});

const wheelThread = async (dy) => {
  const [x, y] = await js("(() => { const r = document.getElementById('stream').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 3)]; })()");
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', pointerType: 'mouse' });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: dy, pointerType: 'mouse' });
  await sleep(300);
};
await section('the scroll place', async () => {
  await fresh();
  await wheelThread(6000);
  const endBefore = await stream();
  const endMid = await drag(256, 450, 456, { steps: 12, during: stream });
  const endS = { ...(await stream()), w: await width('#pinned') };
  const p0 = await width('#session');
  await drag(await panelEdge(), 450, (await panelEdge()) + 60, { steps: 12 });
  const endP = { ...(await stream()), w: await width('#session') };
  check('a reader at the end of the thread is at its end while the sidebar\'s edge is dragged (256 to 456 px), after it, and after the panel\'s (60 px narrower)', endS.w === 456 && near(endP.w, p0 - 60, 2) && endBefore.gap < 1 && endMid.gap < 1 && endS.gap < 1 && endP.gap < 1, { endBefore, endMid, endS, p0, endP });
  await wheelThread(-900);
  const up = await stream();
  await drag(456, 450, 260, { steps: 12 });
  const upS = (await width('#pinned')) === 260 && (await inView(up.first));
  const p1 = await width('#session');
  await drag(await panelEdge(), 450, (await panelEdge()) - 200, { steps: 12 });
  const upP = near(await width('#session'), p1 + 200, 2) && (await inView(up.first));
  check('a reader scrolled up keeps the message he read in view through a drag of either edge (the sidebar to 260 px, the panel 200 px wider)', up.gap > 4 && !!up.first && upS && upP, { up, upS, upP });
});

// ---------- Frame time while dragging ----------

// The time between frames is the machine's as much as the page's (a busy
// machine starves headless Chrome even at rest): it is reported beside
// the same page at rest, with the main thread's work in the long frames
// (long-animation-frame). The row judges the page's own part: the style
// and layout one width change costs, flushed at once.
await section('the frame time', async () => {
  await fresh();
  const frames0 = `(window.__ft = [], window.__loaf = [], window.__ftStop = false, (() => { let last = performance.now(); const tick = (t) => { window.__ft.push(t - last); last = t; if (!window.__ftStop) requestAnimationFrame(tick); }; requestAnimationFrame(tick); })(), window.__po = new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__loaf.push([e.duration, e.scripts.reduce((a, x) => a + x.duration, 0), e.startTime + e.duration - e.styleAndLayoutStart]); }), window.__po.observe({ type: 'long-animation-frame' }), 1)`;
  const frames1 = async () => {
    const r = await js('(window.__ftStop = true, window.__po.disconnect(), { ft: window.__ft.slice(2), loaf: window.__loaf })');
    const ft = r.ft.sort((a, b) => a - b);
    const q = (p) => Math.round(ft[Math.min(ft.length - 1, Math.floor((ft.length - 1) * p))] * 10) / 10;
    const avg = (i) => (r.loaf.length ? Math.round((r.loaf.reduce((a, e) => a + e[i], 0) / r.loaf.length) * 10) / 10 : 0);
    return `${ft.length} frames, median ${q(0.5)} ms, p95 ${q(0.95)} ms; ${r.loaf.length} long frames, their script ${avg(1)} ms and style, layout and paint ${avg(2)} ms on average`;
  };
  await js(frames0);
  await sleep(1200); // frames at rest, to compare
  const rest = await frames1();
  await page.mouse(256, 450);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: 256, y: 450, button: 'left', buttons: 1, clickCount: 1 });
  await js(frames0);
  for (let i = 1; i <= 120; i++) {
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 256 + 300 * Math.sin((i / 120) * Math.PI) ** 2, y: 450, button: 'left', buttons: 1 });
    await sleep(8);
  }
  const dragging = await frames1();
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 256, y: 450, button: 'left', buttons: 0, clickCount: 1 });
  await page.ended();
  const flush = await js(`(() => { const p = document.getElementById('pinned'); const s = document.getElementById('session'); const out = []; for (let i = 0; i < 40; i++) { const t0 = performance.now(); p.style.setProperty('--pinned-w', (256 + (i % 2 ? 150 : 0)) + 'px'); s.getBoundingClientRect(); document.getElementById('thread').getBoundingClientRect(); out.push(performance.now() - t0); } p.style.removeProperty('--pinned-w'); out.sort((a, b) => a - b); return Math.round(out[20] * 10) / 10; })()`);
  console.log(`INFO frames at rest: ${rest}`);
  console.log(`INFO frames while dragging the sidebar's edge (a 36-message thread and a long session open): ${dragging}`);
  console.log(`INFO style and layout of one width change, flushed at once: median ${flush} ms`);
  check(`one width change costs ${flush} ms of style and layout (median; under 16 ms, one frame)`, flush < 16, { flush, rest, dragging });
});

// ---------- The sidebar's own button closes it ----------

// The open sidebar has a button at its top that closes it, as the rail's
// button opens it: the mouse's way, also under 900 px, where no divider
// shows. Its tooltip names Ctrl+B in the thread view, where that key is
// the sidebar's.
await section("the sidebar's Close button", async () => {
  const shutButton = () => js(`(() => { const b = document.querySelector('#pinned .pn-ws .pn-shut'); if (!b || !b.getClientRects().length) return null; const r = b.getBoundingClientRect(), side = document.getElementById('pinned').getBoundingClientRect(); return { tag: b.tagName, label: b.getAttribute('aria-label'), title: b.title, size: [r.width, r.height], inside: r.left >= side.left && r.right <= side.right, mid: Math.round(r.top + r.height / 2), at: [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)] }; })()`);
  const cells = [];
  for (const [view, w] of [['thread', 1440], ['thread', 760], ['slack', 1440]]) {
    await fresh(view, w, { session: false });
    const n0 = s.posts.length;
    let b = await shutButton();
    const cell = { view, w, button: b };
    if (b) {
      await page.mouse(b.at[0], b.at[1]);
      await sleep(80);
      b = cell.button = await shutButton();
      if (view === 'thread' && w === 1440) await page.shot('resize-close-button-1440.png');
      if (w === 760) await page.shot('resize-close-button-760.png');
      await page.mouse(b.at[0], b.at[1], true);
      await sleep(150);
    }
    const open = await box('.rz-open');
    Object.assign(cell, { closed: await js("frameEl.classList.contains('pinned-closed')"), pinned: await box('#pinned'), rail: !!(await box('.rz-rail')), openMid: open && Math.round((open[1] + open[3]) / 2) });
    if (open) {
      await page.click('.rz-open');
      await sleep(150);
    }
    Object.assign(cell, { again: !(await js("frameEl.classList.contains('pinned-closed')")) && !!(await box('#pinned')), posts: posts(n0) });
    cells.push(cell);
  }
  check('the open sidebar has a Close button at its top right, 24 px square, inside the sidebar (thread view at 1440 and 760 px, Slack view at 1440): a click closes the sidebar to the rail, whose Open button sits at the same height and opens it again; nothing goes to slk',
    cells.every((c) => c.button?.tag === 'BUTTON' && c.button.label === 'Close the sidebar' && c.button.size[0] === 24 && c.button.size[1] === 24 && c.button.inside && c.closed && !c.pinned && c.rail && c.openMid === c.button.mid && c.again && !c.posts.length), cells);
  check('its tooltip names Ctrl+B in the thread view, where that key closes the sidebar, and no key in the Slack view, where Ctrl+B is the channel list\'s',
    cells.filter((c) => c.view === 'thread').every((c) => /^Close the sidebar\s+Ctrl\+B$/.test(c.button?.title || '')) && cells.find((c) => c.view === 'slack')?.button?.title === 'Close the sidebar', cells.map((c) => [c.view, c.w, c.button?.title]));
});

// ---------- Under 900 px, full screen, the slk look ----------

await section('under 900 px', async () => {
  await fresh('thread', 760);
  const narrow = { pinned: await width('#pinned'), divider: await box('.rz-pinned'), panelDivider: await box('.rz-session') };
  await page.js("(document.cookie = 'slk.page.pinned-width=400; path=/', 1)");
  await fresh('thread', 760, { keep: true });
  const narrowKept = await width('#pinned');
  await page.key('b', { ctrl: true });
  const narrowClosed = { rail: await box('.rz-rail'), pinned: await box('#pinned') };
  await page.shot('resize-closed-760.png');
  await page.key('b', { ctrl: true });
  check('under 900 px the narrow layout stands: the sidebar 200 px even with 400 kept, no divider; Ctrl+B closes it to the rail and opens it again', narrow.pinned === 200 && !narrow.divider && !narrow.panelDivider && narrowKept === 200 && !!narrowClosed.rail && !narrowClosed.pinned && (await width('#pinned')) === 200, { narrow, narrowKept, narrowClosed });
});
await section('at 1100 px', async () => {
  await fresh('thread', 1100);
  check('at 1100 px the panel sits beside the thread and its divider shows', !!(await box('.rz-session')), {});
});
await section('at 1000 px', async () => {
  await fresh('thread', 1000);
  check('at 1000 px the panel sits under the thread and no panel divider shows; the sidebar\'s does', !(await box('.rz-session')) && !!(await box('.rz-pinned')), {});
});

// In the t3 look t from the Slack view shows the thread view, which is
// its full screen, and t there goes back (unpinned.js): nothing zooms.
await section('full screen', async () => {
  await fresh('slack');
  const before = await js("frameEl.dataset.view || ''");
  await page.key('t');
  await sleep(200);
  await drag(256, 450, 330);
  const z = { before, view: await js("frameEl.dataset.view || ''"), pinned: await width('#pinned'), main: await box('#col-main') };
  await page.key('b', { ctrl: true });
  await page.key('t');
  const zOut = await js("frameEl.classList.contains('pinned-closed') && frameEl.dataset.view === 'slack'");
  await page.key('t');
  const zIn = await js("frameEl.classList.contains('pinned-closed') && frameEl.dataset.view === 'thread'");
  check('in full screen (t from the Slack view: the thread view) the sidebar\'s edge drags (330 px, the thread from its edge to the window\'s), and a closed sidebar stays closed through t and t again', z.before === 'slack' && z.view === 'thread' && z.pinned === 330 && near(z.main[0], 330) && near(z.main[2], 1440) && zOut && zIn, { z, zOut, zIn });
});

await section('the slk look', async () => {
  await fresh('', 1440);
  const slkBefore = { list: await box('#list'), main: await box('#col-main'), chan: await box('#col-chan') };
  await page.js("(document.cookie = 'slk.page.pinned-width=500; path=/', document.cookie = 'slk.page.session-width=600; path=/', 1)");
  await fresh('', 1440, { keep: true });
  await page.key('e', { ctrl: true });
  await sleep(200);
  const slkLook = { look: await js('document.documentElement.dataset.look'), rz: await js("[...document.querySelectorAll('.rz, .rz-rail')].filter((e) => e.getClientRects().length).length"), pinned: await box('#pinned') };
  // The look is a setting slk keeps (Ctrl+E wrote it): only the widths
  // go with the cookies.
  await page.cdp('Network.clearBrowserCookies');
  await fresh('', 1440, { keep: true });
  const slkPlain = { list: await box('#list'), main: await box('#col-main'), chan: await box('#col-chan') };
  await page.js("(document.cookie = 'slk.page.pinned-width=500; path=/', document.cookie = 'slk.page.pinned-closed=1; path=/', 1)");
  await fresh('', 1440, { keep: true });
  const slkKept = { list: await box('#list'), main: await box('#col-main'), chan: await box('#col-chan') };
  check('the slk look draws no divider and no rail, and kept widths and a closed sidebar change none of its boxes', slkLook.look === 'slk' && slkLook.rz === 0 && !slkLook.pinned && JSON.stringify(slkPlain) === JSON.stringify(slkKept) && !!slkBefore.main, { slkLook, slkPlain, slkKept });
});

// ---------- Shots: dark, light, a theme file ----------

await section('the shots', async () => {
  delete s.settings['page.look'];
  for (const theme of ['dark', 'light', 'harbor-night']) {
    await page.cdp('Network.clearBrowserCookies');
    delete s.settings['page.theme'];
    delete s.settings['page.mode'];
    s.settings[theme === 'dark' || theme === 'light' ? 'page.mode' : 'page.theme'] = theme;
    await page.js(`(document.cookie = 'slk.page.pinned-width=300; path=/', 1)`);
    await fresh('thread', 1440, { keep: true });
    await until(() => js(`document.documentElement.dataset.theme === ${JSON.stringify(theme === 'light' ? 'light' : 'dark')}`));
    await page.mouse(Math.round(await panelEdge()), 450);
    await sleep(300); // the hover line's delay (0.25 s), for the shot
    await page.shot(`resize-${theme}-1440.png`);
    await page.mouse(1000, 860);
  }
});

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=look
