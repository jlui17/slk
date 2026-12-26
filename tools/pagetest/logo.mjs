// The page's mark, T3Slack's spool (assets/t3slack.svg): the tab's icon in
// both looks, asked for under the token path and served as an SVG, with
// nothing asked of the origin's root; in the t3 look the pinned sidebar's
// top shows the mark at a fixed 16 px, the name, and the workspace in the
// quieter ink, clipped at the 200 px sidebar, and none of them is a
// control (the top's one control is the sidebar's Close button, at its
// right end); the rows under it sit where they sat before the mark, and a
// redraw of the sidebar moves none of them; the mark keeps its own
// colours in the light and the dark theme while the name follows the
// theme's ink. Run on lib.mjs's stub with fixture/merged/thread and
// fixture/pinned/day.html, headless Chrome; every name is invented.
//
//   node tools/pagetest/logo.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import path from 'node:path';
import { lookOf, stub, browser, check, done, sleep, fixture } from './lib.mjs';

const base = (n) => {
  const f = path.join(fixture('merged', 'thread'), `${n}.html`);
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
};
const day = fs.readFileSync(fixture('pinned', 'day.html'), 'utf8');
const state = { pinned: day };
const parts = {
  ...Object.fromEntries(['head', 'thread', 'box', 'list', 'channel-head', 'channel', 'channel-box', 'outcomes'].map((n) => [n, () => base(n)])),
  pinned: () => state.pinned,
};
const s = await stub({ part: (n) => parts[n]?.(), parts: Object.keys(parts) });

const page = await browser({ width: 1440, height: 900 });
const { js } = page;
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
await page.open(s.url);
await until(() => js("!!document.querySelector('#pinned .pn-row')"));
if ((await lookOf(page)).look !== 't3') await page.key('e', { ctrl: true });
await until(async () => (await lookOf(page)).look === 't3');

// ---------- the tab's icon ----------
const token = new URL(s.url).pathname; // "/<token>/"
const icon = await js(`(() => { const l = document.querySelector('link[rel="icon"]'); return l && { type: l.type, href: l.getAttribute('href'), url: l.href }; })()`);
check('the page names its icon: a link rel=icon of type image/svg+xml, with a relative href under the token path', !!icon && icon.type === 'image/svg+xml' && !/^[/a-z]+:|^\//i.test(icon.href) && icon.url.startsWith(s.url), icon);
const got = icon && (await js(`fetch(${JSON.stringify(icon.url)}).then(async (r) => ({ status: r.status, type: r.headers.get('content-type'), svg: (await r.text()).startsWith('<svg') }))`));
check('the icon is served from the token path as an SVG (200, image/svg+xml)', got?.status === 200 && got.type === 'image/svg+xml' && got.svg, got);
const asked = s.requests.filter((r) => r.includes('.svg') || r.includes('favicon'));
console.log('INFO the icon requests the stub saw:', JSON.stringify(asked));
const outside = () => s.requests.filter((r) => !r.split(' ')[1].startsWith(token));
check('no request leaves the token path (none for /favicon.ico at the root)', outside().length === 0, outside());

// ---------- the sidebar's top ----------
const top = () => js(`(() => {
  const ws = document.querySelector('#pinned .pn-ws');
  if (!ws) return null;
  const r = (e) => e && e.getBoundingClientRect();
  const mark = ws.querySelector('.pn-mark'), name = ws.querySelector('.pn-app'), wsn = ws.querySelector('.pn-wsn');
  const cs = getComputedStyle(document.querySelector('#pinned .pn'));
  return {
    shown: ws.getClientRects().length > 0,
    ws: r(ws).toJSON(), side: r(document.getElementById('pinned')).toJSON(),
    mark: mark && { w: r(mark).width, h: r(mark).height, left: r(mark).left, right: r(mark).right, crisp: mark.getAttribute('shape-rendering'), fills: [...mark.querySelectorAll('path')].map((p) => [p.getAttribute('fill'), getComputedStyle(p).fill]) },
    name: name && { text: name.textContent, color: getComputedStyle(name).color, clipped: name.scrollWidth > name.clientWidth, right: r(name).right },
    wsn: wsn && { text: wsn.textContent, color: getComputedStyle(wsn).color, clipped: wsn.scrollWidth > wsn.clientWidth, overflow: getComputedStyle(wsn).textOverflow, right: r(wsn).right },
    inkBold: cs.getPropertyValue('--ink-bold').trim(), inkMuted: cs.getPropertyValue('--ink-muted').trim(),
    // The top's one control is the sidebar's Close button, at its right
    // end (pinned.go): everything else in it is looked at.
    controls: [ws, ...ws.querySelectorAll('*')].filter((e) => !e.closest('.pn-shut') && (e.matches('a, button, input, [tabindex], [role], .pn-stop') || getComputedStyle(e).cursor === 'pointer')).map((e) => e.outerHTML.slice(0, 60)),
    shuts: ws.querySelectorAll('button.pn-shut').length,
  };
})()`);
// asColour is a CSS colour as the browser computes it.
const asColour = (c) => js(`(() => { const e = document.createElement('i'); e.style.color = ${JSON.stringify(c)}; document.body.append(e); const v = getComputedStyle(e).color; e.remove(); return v; })()`);
const rgb = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;

let t = await top();
check('the sidebar\'s top shows the mark at a fixed 16 x 16 px, drawn pixel for pixel (crispEdges)', t?.mark?.w === 16 && t.mark.h === 16 && t.mark.crisp === 'crispEdges', t?.mark);
check('beside it the name, T3Slack, in the bold ink, then the workspace in the quieter ink', t?.name?.text === 'T3Slack' && t.wsn?.text === 'Tidewater Bikes' && t.name.color === (await asColour(t.inkBold)) && t.wsn.color === (await asColour(t.inkMuted)), t && { name: t.name, wsn: t.wsn });
check('the sidebar\'s top is no control but its Close button: the mark, the name and the workspace are no link, button, role, tab stop or pointer', t?.controls?.length === 0 && t.shuts === 1, t && { controls: t.controls, shuts: t.shuts });

// The rows under the top sit where they sat before the mark: the page
// at this commit's parent, this stub, 1440 x 900, measured the first nav
// row's top at 52 and the first pinned row's at 185 (CSS px).
const BEFORE = { nav: 52, row: 185 };
const rowsAt = () => js(`({ nav: document.querySelector('#pinned .pn-nav').getBoundingClientRect().top, row: document.querySelector('#pinned .pn-row').getBoundingClientRect().top })`);
const at = await rowsAt();
console.log('INFO the first nav row and the first pinned row at', JSON.stringify(at));
check('the first nav row and the first pinned row sit within 2 px of where they sat before the mark', Math.abs(at.nav - BEFORE.nav) <= 2 && Math.abs(at.row - BEFORE.row) <= 2, { at, before: BEFORE });

// ---------- a redraw of the sidebar ----------
const rects = () => js(`[...document.querySelectorAll('#pinned .pn-ws, #pinned .pn-nav, #pinned .pn-row')].map((e) => { const r = e.getBoundingClientRect(); return [r.top, r.left, r.width, r.height].map(Math.round).join(' '); })`);
// The sidebar's rows were first drawn a moment ago, and a press waits out
// the still time of that drawing (page.js, the press rule): the reader
// looks first. slk then draws the sidebar again with every row in its
// place: the rows keep their records, so the redraw costs a press no wait.
// (Asked 30 to 120 ms after the rows first stood, as this part once did,
// the same press waits 230 to 330 ms with the redraw and without it: what
// is left of the first drawing's 400 ms.)
const firstRow = await js(`(() => { const r = document.querySelector('#pinned .pn-row').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
await page.untilClickActs(firstRow);
const before = await rects();
state.pinned = day.replace('data-team="', 'data-redraw="1" data-team="');
s.push('pinned');
await until(() => js(`document.querySelector('#pinned .pn')?.dataset.redraw === '1'`));
await page.seen();
const after = await rects();
const waits = await js(`slk.clickWaits(${firstRow[0]}, ${firstRow[1]})`);
check('a redraw of the sidebar moves no row: the top, the nav rows and the pinned rows keep their boxes, and the first row takes a press at once, with no still time to wait out', JSON.stringify(before) === JSON.stringify(after) && waits === 0, { changed: after.filter((r, i) => r !== before[i]), waits });

// ---------- themes ----------
for (const theme of ['light', 'dark']) {
  await page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
  await until(async () => (await lookOf(page)).theme === theme);
  t = await top();
  check(`in the ${theme} theme the mark keeps its own colours and the name takes the theme's bold ink`,
    (await lookOf(page)).theme === theme && !!t?.mark?.fills.every(([attr, computed]) => rgb(attr) === computed) && t.name?.color === (await asColour(t.inkBold)), { theme: await lookOf(page), fills: t?.mark?.fills, name: t?.name?.color, ink: t?.inkBold });
  await page.shot(`logo-top-${theme}-1440.png`);
}
await page.cdp('Emulation.setEmulatedMedia', { features: [] });

// ---------- the 200 px sidebar ----------
await page.size(760, 900);
await page.asReader("slk.pinned.view('thread')");
state.pinned = day.replace('>Tidewater Bikes<', '>Tidewater Bikes and Repair Collective of the Lower Valley<');
s.push('pinned');
await until(() => js(`(document.querySelector('#pinned .pn-wsn') || document.querySelector('#pinned .pn-ws'))?.textContent.includes('Tidewater Bikes and')`));
await page.seen();
t = await top();
check('at the 200 px sidebar a long workspace is clipped with an ellipsis, and the mark and the name show whole inside the sidebar',
  t?.side.width === 200 && t.wsn?.clipped && t.wsn.overflow === 'ellipsis' && t.name && !t.name.clipped && t.mark?.w === 16 && t.mark.left >= t.side.left && t.wsn.right <= t.side.right, t && { side: t.side.width, name: t.name, wsn: t.wsn, mark: t.mark && { w: t.mark.w, left: t.mark.left } });
await page.shot('logo-top-200.png');
await page.size(1440, 900);

// ---------- the slk look ----------
await page.key('e', { ctrl: true });
await until(async () => (await lookOf(page)).look === 'slk');
t = await top();
const slkIcon = await js(`document.querySelector('link[rel="icon"]')?.getAttribute('href') ?? null`);
check('the slk look keeps the tab\'s icon and draws no sidebar top', (await lookOf(page)).look === 'slk' && slkIcon === icon?.href && !!icon && !t?.shown, { look: await lookOf(page), slkIcon, shown: t?.shown });
await page.key('e', { ctrl: true });

check('no request left the token path by the end', outside().length === 0, outside());
check('the page threw nothing', page.scriptErrors().length === 0, page.scriptErrors());
done();
// page-test: areas=look
