// zoom-sidebar: in the t3 look the thread's full screen is the thread
// view (unpinned.js, t): it keeps the pinned sidebar and fills only the
// room right of it, and t there goes back to the Slack view. From the
// Slack view's thread and from the thread view, at 1440, 1100 and 760:
//   t shows the other view, nothing zooms, and the sidebar's box is the
//     same before and after t, and shows;
//   in the thread view the thread's column fills the room from the
//     sidebar's right edge to the window's, with its box;
//   h from the thread puts the keyboard in the sidebar;
//   a press on another pinned row right after t acts at once (the row
//     did not move: slk.clickWaits answers 0), opens that thread, and
//     the thread view stays;
//   a reader at the end of the thread is at its end after t and after t
//     again, and one scrolled up keeps the first message he reads at its
//     place on screen within 1 px when the column keeps its width.
// At 1440: a channel list hidden with Ctrl+B before t is still hidden
// after t and t again, the sidebar shown throughout; in the slk look t
// is the zoom (zoom.js), which fills the page as before. Run on lib.mjs's stub and headless
// Chrome; every name is invented.
//
//   node tools/pagetest/zoom-sidebar.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import path from 'node:path';
import { stub, browser, check, done, sleep, esc, fixture } from './lib.mjs';

const base = (n) => fs.readFileSync(path.join(fixture('merged', 'thread'), `${n}.html`), 'utf8');
const ts = (st, n) => fs.readFileSync(fixture('threadstate', st, `${n}.html`), 'utf8');
const OTHER = 'C12/1765200002.000100'; // a pinned row that is not the open thread
// The open thread: new-1's, with 30 more replies so it scrolls.
const filler = (i) => `<article class="msg" id="m-${1796836000 + i * 60}.000100"><time class="time" title="Today">9:${String(10 + i).padStart(2, '0')}<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">${i % 2 ? 'Rowan Ashby' : 'Owen Pike'}</span></div><div class="body"><p>Note ${i} on the receipt layout: the footer prints the dock number and the bike's tag twice when the paper runs low.</p></div></div></article>`;
const longThread = (() => {
  const h = ts('new-1', 'thread');
  const at = h.indexOf('<article class="msg" id="m-1796838480.000100"');
  return h.slice(0, at) + Array.from({ length: 30 }, (_, i) => filler(i)).join('') + h.slice(at);
})();
// What opening OTHER shows: another's parts, under OTHER's key.
const otherOf = (n) => {
  const h = ts('another', n);
  return h.replaceAll(ts('another', 'thread-state').match(/data-thread="([^"]*)"/)[1], OTHER);
};

const state = { open: 'new-1', outcomes: [] };
const part = (n) => (state.open === 'new-1' ? (n === 'thread' ? longThread : ts('new-1', n)) : otherOf(n));
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel', 'channel-box'].map((n) => [n, () => base(n)])),
  head: () => part('head'),
  thread: () => part('thread'),
  box: () => part('box'),
  pinned: () => part('pinned'),
  'thread-state': () => part('thread-state'),
  outcomes: () => '<div>' + state.outcomes.map(([id, st]) => `<i data-id="${esc(id)}" data-state="${st}"></i>`).join('') + '</div>',
};
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
    state.outcomes.push([b.id, 'done']);
    if (b.type === 'open-pinned-thread' && `${b.channel}/${b.thread}` === OTHER) {
      state.open = 'other';
      s.push('outcomes', 'head', 'thread', 'box', 'pinned', 'thread-state', { by: b.id });
      return;
    }
    s.push('outcomes');
  },
});

const page = await browser({ width: 1440, height: 900 });
const { js } = page;
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
// layout: the sidebar's box, the thread column's, the window's width and
// what the zoom and the keyboard are.
const layout = () => js(`(() => {
  const box = (sel) => { const el = document.querySelector(sel); if (!el || !el.getClientRects().length) return null; const r = el.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map((v) => Math.round(v * 10) / 10); };
  return { zoom: frameEl.classList.contains('thread-zoom'), view: frameEl.dataset.view || '', pinned: box('#pinned'), main: box('#col-main'), list: box('#list'), chan: box('#col-chan'), compose: box('#compose'), width: innerWidth,
    open: document.querySelector('#thread > .msgs')?.dataset.thread || '', inSide: slk.pinnedList.active(), col: slk.col?.id };
})()`);
const same = (a, b) => !!a && !!b && a.every((v, i) => Math.abs(v - b[i]) < 0.5);
const stream = () => js(`(() => { const s = document.getElementById('stream'); const r = s.getBoundingClientRect(); const first = [...s.querySelectorAll('article.msg')].find((m) => { const b = m.getBoundingClientRect(); return b.top >= r.top && b.bottom <= r.bottom; }); return { gap: Math.round(s.scrollHeight - s.scrollTop - s.clientHeight), first: first?.id || '', firstTop: first ? Math.round(first.getBoundingClientRect().top * 10) / 10 : null, width: Math.round(r.width) }; })()`);
// firstTop is where message id's top is on screen: the views differ in
// what they draw above the stream (the thread view has the thread's
// state under its header), so the stream's own top moves with t, and
// what he reads must not.
const firstTop = (id) => js(`(() => { const m = document.getElementById(${JSON.stringify(id)}); return m ? Math.round(m.getBoundingClientRect().top * 10) / 10 : null; })()`);

// fresh loads the page with the open thread, in look and view, at width.
const fresh = async (look, view, width) => {
  state.open = 'new-1';
  s.push(...Object.keys(parts));
  await page.size(width, 900);
  await page.open(s.url);
  await until(() => js("!!document.querySelector('#thread article.msg') && !!document.querySelector('#pinned .pn-row')"));
  if ((await js('document.documentElement.dataset.look')) !== look) await page.key('e', { ctrl: true });
  if (look === 't3') await page.asReader(`slk.pinned.view(${JSON.stringify(view)})`);
  await page.asReader('(slk.pinnedList.leave(), slk.list.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)');
  await sleep(300);
};
const wheelThread = async (dy) => {
  const [x, y] = await js("(() => { const r = document.getElementById('stream').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 3)]; })()");
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', pointerType: 'mouse' });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: dy, pointerType: 'mouse' });
  await sleep(300);
};

for (const view of ['slack', 'thread']) {
  const other = view === 'slack' ? 'thread' : 'slack';
  for (const width of [1440, 1100, 760]) {
    const at = `t3 ${view} view at ${width}`;
    await fresh('t3', view, width);
    const before = await layout();
    await page.key('t');
    await sleep(200);
    const after = await layout();
    if (width === 1440) await page.shot(`zoom-sidebar-${view}-1440.png`);
    check(`${at}: t shows the ${other} view, nothing zooms, and the sidebar's box is the one it had`, after.view === other && !after.zoom && !!before.pinned && same(before.pinned, after.pinned), { before: before.pinned, after: after.pinned, view: after.view, zoom: after.zoom });
    // The thread view, on whichever side of t it is; the rows below run in it.
    const full = view === 'thread' ? before : after;
    check(`${at}: in the thread view the thread's column fills the room right of the sidebar, with its box; no list, no channel column`, full.view === 'thread' && !!full.main && !!full.pinned && Math.abs(full.main[0] - full.pinned[2]) < 1.5 && Math.abs(full.main[2] - full.width) < 0.5 && !!full.compose && !full.list && !full.chan, full);
    if (view === 'thread') await page.key('t');
    // h from the thread reaches the sidebar.
    await page.key('h');
    const h = await layout();
    check(`${at}: h from the thread puts the keyboard in the sidebar`, h.inSide && h.view === 'thread', h);
    await page.asReader('(slk.pinnedList.leave(), slk.focusColumn(thread), true)');
    // A press on another pinned row right after t (out and in again).
    await page.key('t');
    await page.key('t');
    const xy = await js(`(() => { const r = document.querySelector('#pinned .pn-row[data-key="${OTHER}"]').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()`);
    const waits = await js(`slk.clickWaits(${xy[0]}, ${xy[1]})`);
    const n = s.posts.length;
    await page.mouse(xy[0], xy[1], true);
    const opened = await until(async () => (await layout()).open === OTHER);
    const o = await layout();
    check(`${at}: a press on another pinned row right after t acts at once (clickWaits ${waits} ms) and opens its thread, the thread view kept`, waits === 0 && s.posts.slice(n).some((p) => p.type === 'open-pinned-thread') && opened && o.view === 'thread' && !o.zoom && same(o.pinned, before.pinned), { waits, posts: s.posts.slice(n).map((p) => p.type), o });
    // The scroll place through the zoom: at the end, then scrolled up.
    await fresh('t3', view, width);
    await wheelThread(4000);
    const endBefore = await stream();
    await page.key('t');
    await sleep(300);
    const endIn = await stream();
    await page.key('t');
    await sleep(300);
    const endOut = await stream();
    check(`${at}: a reader at the end of the thread is at its end after t and after t again`, endBefore.gap < 1 && endIn.gap < 1 && endOut.gap < 1, { endBefore, endIn, endOut });
    await wheelThread(-600);
    const up = await stream();
    await page.key('t');
    await sleep(300);
    const upIn = { ...(await stream()), kept: await firstTop(up.first) };
    await page.key('t');
    await sleep(300);
    const upOut = { ...(await stream()), kept: await firstTop(up.first) };
    // A column that changes width wraps anew; the first message's top
    // stays where it is on screen either way.
    check(`${at}: a reader scrolled up keeps the first message he reads in place on screen through t and t again`, up.gap > 4 && Math.abs(upIn.kept - up.firstTop) < 1 && Math.abs(upOut.kept - up.firstTop) < 1, { up, upIn, upOut });
  }
}

// Ctrl+B: the channel list hidden before t stays hidden after t and t
// again, in the Slack view, the sidebar shown throughout.
await fresh('t3', 'slack', 1440);
const shownBefore = await layout();
await page.key('b', { ctrl: true });
await page.key('t');
const zoomedB = await layout();
await page.key('t');
const afterB = await layout();
check('t3 slack view at 1440: a channel list hidden with Ctrl+B stays hidden after t and t again, the sidebar shown throughout', !!shownBefore.list && zoomedB.view === 'thread' && afterB.view === 'slack' && !afterB.list && !afterB.zoom && same(zoomedB.pinned, shownBefore.pinned) && same(afterB.pinned, shownBefore.pinned), { shownBefore, zoomedB, afterB });
await page.key('b', { ctrl: true });

// The slk look draws no sidebar: the zoom fills the page as before.
await fresh('slk', '', 1440);
await page.key('t');
const slkLook = await layout();
await page.shot('zoom-sidebar-slk-1440.png');
check('slk look at 1440: t fills the page with the thread, no sidebar', slkLook.zoom && !slkLook.pinned && !!slkLook.main && slkLook.main[0] === 0 && slkLook.main[2] === 1440, slkLook);

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=sidebar,look
