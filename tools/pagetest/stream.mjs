// The notice that slk stopped (stream.js): when the page's slk quits, the
// page says so at once; the notice moves no control as it shows or goes; a
// press where it shows lands on it, not on the control it hides, and a
// press on that control within the still time after it goes is refused; a key that acts while it shows sends slk nothing, and
// nothing it held back reaches slk once slk is back; when slk answers at
// the same address again the notice goes and the page catches up; an
// address that answers as something else says so; the notice is one line,
// clear of the window's sides and of the header's lower edge, in a wide
// window and a narrow one. Run on lib.mjs's stub
// and headless Chrome, slk's quit played by closing the stub's server;
// every name is invented.
//
//   node tools/pagetest/stream.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import net from 'node:net';
import http from 'node:http';
import path from 'node:path';
import { lookOf, stub, browser, check, done, sleep, esc, fixture } from './lib.mjs';

const base = (n) => fs.readFileSync(path.join(fixture('merged', 'thread'), `${n}.html`), 'utf8');
const fx = (n) => fs.readFileSync(fixture('threadstate', 'agent-waits', `${n}.html`), 'utf8');
const outcomes = [];
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel-box', 'channel'].map((n) => [n, () => base(n)])),
  ...Object.fromEntries(['box', 'head', 'thread', 'pinned', 'thread-state'].map((n) => [n, () => fx(n)])),
  outcomes: () => '<div>' + outcomes.map(([id, st]) => `<i data-id="${esc(id)}" data-state="${st}"></i>`).join('') + '</div>',
};
const slkLike = () => stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
    outcomes.push([b.id, 'done']);
  },
});
const s = await slkLike();
const port = Number(new URL(s.url).port);

const page = await browser({ width: 1440, height: 900 });
await page.open(s.url);
const { js } = page;
const { look } = await lookOf(page);
const until = async (fn, ms = 4000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
const notice = () => js(`(() => {
  const n = document.getElementById('stream-down');
  if (!n || n.hidden || !n.getClientRects().length) return null;
  const r = n.getBoundingClientRect();
  const under = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return { text: n.textContent, takesPress: n === under || n.contains(under) };
})()`);
// controls is where every control of the page is, by its place in the
// page's order.
const controls = () => js(`JSON.stringify([...document.querySelectorAll('button, a[href], [data-action], input, textarea, select, [tabindex]')].filter((e) => e.getClientRects().length && e.id !== 'stream-down').map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((v) => Math.round(v * 10) / 10).join(','); }))`);
// fit is how the notice sits: the lines its words take, how far it is
// from the window's left and right edges, its lower edge, and the lower
// edge of each header that shows.
const fit = () => js(`(() => {
  const n = document.getElementById('stream-down');
  const r = n.getBoundingClientRect();
  const words = document.createRange();
  words.selectNodeContents(n);
  return {
    lines: new Set([...words.getClientRects()].map((q) => Math.round(q.top))).size,
    sides: [Math.round(r.left), Math.round(document.documentElement.clientWidth - r.right)],
    bottom: Math.round(r.bottom),
    heads: [...document.querySelectorAll('header.head')].filter((h) => h.getClientRects().length).map((h) => Math.round(h.getBoundingClientRect().bottom)),
  };
})()`);
// fits: one line, 24 px or more of the window left at each side (nearer,
// slivers of what lies under it show past its ends), and ending above
// every header's lower edge, so it reaches over no row under a header.
const fits = (f) => f.lines === 1 && f.sides.every((v) => v >= 24) && f.heads.length > 0 && f.heads.every((h) => f.bottom <= h);
const toasts = () => js(`[...document.querySelectorAll('.toast')].filter((t) => t.getClientRects().length).map((t) => t.textContent.trim())`);
const actions = (server, type) => server.posts.filter((p) => p.type === type);

// ---------- slk runs ----------
check('the stub shows the pinned thread', await until(() => js(`!!document.querySelector('#thread > .msgs article')`)));
await page.asReader('slk.pinned?.view?.("thread"), true');
await sleep(200);
await page.asReader("(slk.pinnedList?.leave?.(), slk.list.leave(), document.activeElement?.blur?.(), slk.focusColumn(document.getElementById('thread')), true)");
await sleep(200);
await page.endHold();
check('while slk runs, no notice', (await notice()) === null, await notice());
// A control of the page's own under where the notice shows, which the
// reader's pointer rests on: the press rule counts it as any control.
await js(`(() => {
  const b = document.createElement('button');
  b.id = 'under-notice'; b.type = 'button'; b.textContent = 'Under the notice';
  b.style.cssText = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);width:120px;height:20px;z-index:10;font-size:11px';
  b.addEventListener('click', () => { window.underPressed = (window.underPressed || 0) + 1; });
  document.getElementById('frame').append(b);
  return true;
})()`);
await sleep(600);
const under = await js(`(() => { const r = document.getElementById('under-notice').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()`);
const before = await controls();
const toggled = await js(`(() => {
  const n = document.getElementById('stream-down');
  if (!n) return false;
  const at = () => JSON.stringify([...document.querySelectorAll('button, a[href], [data-action], input, textarea, select, [tabindex]')].filter((e) => e.getClientRects().length && e !== n).map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }));
  const was = at();
  n.textContent = 'x'; n.hidden = false;
  const shown = at();
  n.hidden = true;
  return was === shown && was === at();
})()`);
check('the notice showing or going, alone, moves no control', toggled);

// ---------- slk quits ----------
const server = [...s.streams][0]?.socket?.server;
check('the stub\'s server is found through its stream', !!server);
for (const r of s.streams) r.socket.destroy();
server.close();
server.closeAllConnections?.();
// What answers at slk's address while slk is gone: a port that takes the
// connection and never answers, so a request the page sent would arrive.
const held = [];
const hung = net.createServer((c) => {
  let first = '';
  c.on('data', (d) => {
    first += d;
    const line = first.split('\r\n')[0];
    if (line && !held.some((h) => h.c === c)) held.push({ c, line });
  });
  c.on('error', () => {});
});
await new Promise((r) => hung.listen(port, '127.0.0.1', r));
check('slk gone: the notice shows within 2 s', await until(async () => !!(await notice()), 2000), await notice());
const shown = await notice();
check('the notice says slk stopped and that nothing is sent', /^slk stopped\./.test(shown?.text || '') && /nothing you press is sent/.test(shown?.text || ''), shown);
check('a press where the notice shows lands on the notice, as on the hold\'s banner', shown && shown.takesPress, shown);
const onUnder = await js(`(() => { const e = document.elementFromPoint(${under[0]}, ${under[1]}); return e?.id || e?.tagName; })()`);
check('the control the notice came over is not under the pointer any more', onUnder === 'stream-down', onUnder);
await page.refusedPress('a press on the notice, which does nothing');
await page.mouse(under[0], under[1], true);
await sleep(150);
check('a press on the notice does not reach the control under it', !(await js('window.underPressed || 0')), await js('window.underPressed || 0'));
await page.asReader("(document.activeElement?.blur?.(), slk.focusColumn(document.getElementById('thread')), true)");
await sleep(100);
check('no control moved as the notice showed', (await controls()) === before);
await page.shot(`stream-down-${look}.png`);

// ---------- a key that acts while slk is gone ----------
if (look === 't3') {
  const sentBefore = held.filter((h) => /^POST /.test(h.line)).length;
  await page.key('e'); // Settle, on the open pinned thread
  await sleep(1200);
  const posted = held.filter((h) => /^POST /.test(h.line)).slice(sentBefore);
  check('e while the notice shows sends slk nothing', posted.length === 0, posted.map((h) => h.line));
  const said = await toasts();
  check('e says nothing was sent', said.some((t) => t.includes('slk is not running, so nothing was sent.')), said);
}

// ---------- the notice fits a wide window and a narrow one ----------
for (const w of [1440, 520]) {
  await page.size(w, 900);
  const f = await fit();
  check(`${w} px: the notice is one line, 24 px or more from each side of the window, and ends above the header's lower edge`, fits(f), f);
  if (w === 520) await page.shot(`stream-down-narrow-${look}.png`);
}
await page.size(1440, 900);

// ---------- slk is back at the same address ----------
for (const h of held) h.c.destroy();
hung.close();
await new Promise((r) => setTimeout(r, 100));
const s2 = await slkLike();
const piped = [];
const back = net.createServer((c) => {
  const up = net.connect(Number(new URL(s2.url).port), '127.0.0.1');
  piped.push(c, up);
  c.pipe(up).pipe(c);
  c.on('error', () => up.destroy());
  up.on('error', () => c.destroy());
});
await new Promise((r) => back.listen(port, '127.0.0.1', r));
check('slk back: the notice goes', await until(async () => (await notice()) === null, 4000), await notice());
await sleep(50);
const waits = await js(`slk.clickWaits(${under[0]}, ${under[1]})`);
check('the control the notice hid is new to the pointer: a press on it right after the notice goes waits', waits > 150, waits);
check('slk back: the page shows the thread again', await until(() => js(`!!document.querySelector('#thread > .msgs article')`), 2000));
await sleep(1000);
check('nothing held back reaches slk once it is back', actions(s2, 'settle-thread').length === 0, s2.posts.map((p) => p.type));
if (look === 't3') {
  await page.endHold();
  await page.asReader("(document.activeElement?.blur?.(), slk.focusColumn(document.getElementById('thread')), true)");
  await page.key('e');
  check('slk back: e sends again', await until(async () => actions(s2, 'settle-thread').length === 1, 2000), s2.posts.map((p) => p.type));
}

// ---------- the address answers, but not as slk ----------
const s2server = [...s2.streams][0]?.socket?.server;
back.close();
for (const c of piped) c.destroy();
s2server?.close();
s2server?.closeAllConnections?.();
const other = http.createServer((req, res) => {
  res.statusCode = 404;
  res.end();
});
await new Promise((r) => setTimeout(r, 100));
await new Promise((r) => other.listen(port, '127.0.0.1', r));
check('an address that answers as something else: the notice says to open the page again', await until(async () => /no longer answers at this address/.test((await notice())?.text || ''), 4000), await notice());
check('it says to open the page again from slk', (await notice())?.text === 'slk no longer answers at this address. Open the page again from slk.', await notice());
for (const w of [1440, 520]) {
  await page.size(w, 900);
  const f = await fit();
  check(`${w} px: that notice is one line too, 24 px or more from each side of the window, and ends above the header's lower edge`, fits(f), f);
  if (w === 520) await page.shot(`stream-gone-narrow-${look}.png`);
}
await page.size(1440, 900);
other.close();

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
