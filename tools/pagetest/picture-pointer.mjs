// A picture leaves the pointer where the check put it (lib.mjs: b.shot,
// b.size): with the pointer at rest on a message, a screenshot or a new
// size sends the page no mouse event at another place, so the page's own
// test of whether the pointer moved (page.js, slk.pointerMoved) never
// says it did, and what is under the pointer stays under it. Run on
// lib.mjs's stub with fixture/merged/thread, headless Chrome; every name
// is invented.
//
//   node tools/pagetest/picture-pointer.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import path from 'node:path';
import { stub, browser, check, done, sleep, fixture } from './lib.mjs';

const base = (n) => {
  const f = path.join(fixture('merged', 'thread'), `${n}.html`);
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
};
const parts = Object.fromEntries(['head', 'thread', 'box', 'list', 'channel-head', 'channel', 'channel-box', 'outcomes'].map((n) => [n, () => base(n)]));
const s = await stub({ part: (n) => parts[n]?.(), parts: Object.keys(parts) });

const page = await browser({ width: 1440, height: 900 });
const { js } = page;
await page.open(s.url);

// The pointer comes to rest on the thread's last message, and the page
// records every mouse event from then on: where it says the pointer is,
// and whether the page takes it for the pointer moving.
const at = await js(`(() => { const r = [...document.querySelectorAll('#stream article.msg')].at(-1).getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()`);
await page.mouse(at[0], at[1], false);
await sleep(200);
const under = () => js(`(() => { const m = document.elementFromPoint(${at[0]}, ${at[1]})?.closest('article.msg'); return { id: m?.id || '', hovered: !!m?.matches(':hover') }; })()`);
const rested = await under();
await js(`(() => { window.__mouse = []; for (const type of ['mouseover', 'mousemove']) addEventListener(type, (e) => window.__mouse.push({ type, x: e.clientX, y: e.clientY, moved: slk.pointerMoved() }), true); return true; })()`);
// seen is the mouse events the page got since the last call. A key the
// page does nothing with comes first: Chrome sends what it still owes
// the pointer with the next input.
const seen = async () => {
  await sleep(300);
  await page.blankKey();
  await sleep(100);
  return js('window.__mouse.splice(0)');
};
const moves = (events) => events.filter((e) => e.moved || e.x !== at[0] || e.y !== at[1]);
check('the pointer rests on a message, which shows as under it', !!rested.id && rested.hovered && moves(await seen()).length === 0, { at, rested });

await page.shot('picture-pointer-at-rest-1440.png');
let events = await seen();
check('a picture sends the page no mouse event at another place, and none it takes for the pointer moving', moves(events).length === 0, { at, events });

// Another width draws the page again under the pointer, and the size's
// own picture is taken while that is new: a mouseover at the pointer's
// place, on what is under it now, is Chrome's and right; one anywhere
// else is not.
await page.size(1320, 900);
events = await seen();
check('nor does another width, whose picture is taken with the page just drawn again under the pointer', moves(events).length === 0, { at, events });
await page.shot('picture-pointer-at-rest-1320.png');
events = await seen();
check('nor a picture at that width', moves(events).length === 0, { at, events });
await page.size(1440, 900);
events = await seen();
check('nor the first width again', moves(events).length === 0, { at, events });
const now = await under();
check('after them all the message under the pointer is the one it came to rest on', now.id === rested.id && now.hovered, { rested, now });

check('the page threw nothing', page.scriptErrors().length === 0, page.scriptErrors());
done();
// page-test: areas=hold-press
