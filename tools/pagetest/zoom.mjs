// The thread at full screen: t and the thread header's button fill the
// page with the thread and go back; the hidden channel is not reported
// seen. In the slk look that is the zoom (zoom.js), which closing the
// thread ends; in the t3 look it is the thread view (unpinned.js), the
// sidebar kept, and nothing zooms. Run on lib.mjs's stub and headless
// Chrome; every person and message is invented.
//
//   node tools/pagetest/zoom.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, fixture } from './lib.mjs';

const fx = (name) => fs.readFileSync(fixture('merged', 'nothread', name), 'utf8');
const P = '1796290860.000100';
const state = { open: true, outcomes: [] };
const parts = {
  list: () => fx('list.html'),
  'channel-head': () => fx('channel-head.html'),
  channel: () => fx('channel.html'),
  'channel-box': () => fx('channel-box.html'),
  head: () => (state.open ? '<div class="head-in" data-title="Thread in #kiosk-app"><span class="where">#kiosk-app</span><span class="chan">Thread from Ines Okafor</span></div>' : '<div class="head-in" data-title="slk"><span class="chan">slk</span></div>'),
  thread: () => (state.open ? fs.readFileSync(fixture('files', 'thread.html'), 'utf8') : '<div class="msgs" data-team="" data-thread=""><p class="empty">No thread is open in slk.</p></div>'),
  box: () => (state.open ? `<div data-team="T1" data-thread="C1/${P}" data-draft="" data-hold="" data-acks="" data-blocked="" data-also="Also send to #kiosk-app"></div>` : '<div data-thread=""></div>'),
  outcomes: () => '<div>' + state.outcomes.map(([id, st]) => `<i data-id="${id}" data-state="${st}"></i>`).join('') + '</div>',
  commands: () => '<div data-workspace="Tidewater Bikes"><i data-col="channel" data-place="T1 C1/" data-where="in #kiosk-app"></i></div>',
};
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
    state.outcomes.push([b.id, 'done']);
    if (b.type === 'close-thread') state.open = false;
    s.push('outcomes', 'head', 'thread', 'box');
  },
});
const page = await browser({ width: 1440, height: 900 });
const { shot } = page;
await page.open(s.url);
await sleep(600);
// The zoom is the slk look's: these rows run there, and the t3 look's
// rows are at the end.
const look = () => page.js('document.documentElement.dataset.look');
if ((await look()) !== 'slk') await page.key('e', { ctrl: true });
check('the zoom\'s rows run in the slk look', (await look()) === 'slk', await look());
const until = async (fn, ms = 2000) => {
  for (let t = 0; t < ms; t += 25) {
    if (await fn()) return true;
    await sleep(25);
  }
  return false;
};

// ---------- t: the thread at full screen ----------
const L = () => page.js(`(() => {
  const vis = (sel) => { const el = document.querySelector(sel); return !!el && el.getClientRects().length > 0; };
  const w = (sel) => Math.round(document.querySelector(sel)?.getBoundingClientRect().width || 0);
  // The room the thread may fill: the window less the pinned sidebar,
  // which the t3 look keeps at the left (look-t3-pinned.css).
  const pinned = document.getElementById('pinned');
  const room = Math.round(innerWidth - (pinned.getClientRects().length ? pinned.getBoundingClientRect().right : 0));
  return { zoom: document.getElementById('frame').classList.contains('thread-zoom'), view: document.getElementById('frame').dataset.view || '', list: vis('#list'), chan: vis('#col-chan'), main: w('#col-main'), room,
    content: w('#thread'), box: vis('#compose'), where: vis('#head .where') ? document.querySelector('#head .where').textContent : '',
    button: document.querySelector('#head .zoom')?.getAttribute('aria-pressed') || '', label: document.querySelector('#head .zoom')?.getAttribute('aria-label') || '', onButton: !!document.activeElement?.matches('#head .zoom'),
    col: slk.col?.id, keyline: document.getElementById('hints').textContent };
})()`);
const lastLook = () => s.looks.at(-1)?.seen || [];
check('the thread is open beside the channel at 1440', !(await L()).zoom && (await L()).chan && (await L()).list, await L());
check('the thread header has the button, not pressed', (await L()).button === 'false');
await page.js('stream.scrollTop = stream.scrollHeight; chanStream.scrollTop = chanStream.scrollHeight');
await page.key('G');
check('both columns count as seen before the zoom', await until(() => lastLook().includes('C1/') && lastLook().includes(`C1/${P}`)), lastLook());
await page.key('t');
let z = await L();
check('t fills the page with the thread: no list, no channel column', z.zoom && !z.list && !z.chan && z.main === z.room, z);
check('the thread keeps its reading width, with its box', z.content > 600 && z.content < 760 && z.box, z);
check('its header names the channel', z.where === '#kiosk-app', z);
check('the keyboard is in the thread, and the key line says how to leave', z.col === 'thread' && z.keyline.includes('Leave full screen'), z);
check('the button shows the zoom', z.button === 'true', z);
await page.key('j');
check('the hidden channel is no longer reported seen', await until(() => !lastLook().includes('C1/') && lastLook().includes(`C1/${P}`)), lastLook());
await page.key('h');
check('h does not take the keyboard to the hidden channel', (await L()).col === 'thread', await L());
await shot('zoom-1440.png');
await page.click('#head .zoom');
z = await L();
check('the header button goes back to the columns', !z.zoom && z.chan && z.list && z.button === 'false', z);
// The button stays in the header when the zoom turns (zoom.js), and it
// gives the cursor up as it acts: his click leaves the cursor on the
// body and his keys in the thread, so a Space after it turns nothing.
const cursorAt = () => page.js("document.activeElement === document.body ? 'body' : document.activeElement.tagName.toLowerCase() + '.' + document.activeElement.className");
const afterClick = await cursorAt();
await page.key(' ');
await sleep(200);
z = await L();
check('a click on the button leaves the cursor off it (on the body, his keys in the thread), and a Space after it does not turn the zoom', afterClick === 'body' && z.col === 'thread' && !z.zoom, { afterClick, after: await cursorAt(), z });
if (z.zoom) await page.key('t');
await page.key('t');
await page.key('t');
check('t again goes back too', !(await L()).zoom && (await L()).list, await L());

// Ctrl+B's hidden list stays hidden after a zoom.
await page.key('b', { ctrl: true });
await page.key('t');
await page.key('t');
check('a list hidden before the zoom stays hidden after it', !(await L()).list && !(await L()).zoom, await L());
await page.key('b', { ctrl: true });

// Closing the thread ends the zoom.
await page.key('t');
await page.key('q');
check('closing the thread ends the zoom', await until(async () => !(await L()).zoom && (await L()).list && (await L()).chan), await L());
check('with no thread, t does nothing', await (async () => { await page.key('t'); return !(await L()).zoom; })());

// ---------- 760, where the thread already takes the channel's place ----------
state.open = true;
s.push('head', 'thread', 'box');
await page.size(760, 900);
await sleep(300);
// slk opened the thread over the channel the keys were in: the page says
// nothing of it, and his next key, t, acts (the row below).
check('at 760 slk\'s thread over the channel says nothing of slk moving', !(await page.js("/Keys held|on its own/.test(document.body.innerText)")));
await page.key('t');
z = await L();
check('at 760 t hides the list and shows the thread alone', z.zoom && !z.list && !z.chan && z.main === z.room && z.box && z.where === '#kiosk-app', z);
await shot('zoom-760.png');
await page.key('t');
check('and t comes back', !(await L()).zoom && (await L()).list, await L());

// ---------- the t3 look: t is the thread view, and nothing zooms ----------
await page.size(1440, 900);
await page.key('e', { ctrl: true });
await sleep(300);
await page.asReader("(slk.pinned.view('slack'), slk.list.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)");
z = await L();
check('in the t3 look the thread is open beside the channel, in the Slack view', (await look()) === 't3' && z.view === 'slack' && !z.zoom && z.chan && z.list && z.button === 'false', z);
await page.key('t');
z = await L();
check('there t shows the thread view: the thread fills the room right of the sidebar, no list, no channel column, and nothing zooms', z.view === 'thread' && !z.zoom && !z.list && !z.chan && z.main === z.room && z.box, z);
check('the keyboard is in the thread, the button is pressed and the key line says how to leave', z.col === 'thread' && z.button === 'true' && z.keyline.includes('Leave full screen'), z);
await page.key('j');
check('the channel the thread view hides is not reported seen', await until(() => !lastLook().includes('C1/') && lastLook().includes(`C1/${P}`)), lastLook());
await shot('zoom-t3-1440.png');
await page.click('#head .zoom');
z = await L();
// The key line has no room for t beside a message's keys in the Slack
// view at this width: the button says where t goes.
check('the header button goes back to the Slack view, the thread at its right; the button says "Full screen" again, and the cursor has left it, so a Space after the click does not turn the view back',
  z.view === 'slack' && !z.zoom && z.chan && z.list && z.button === 'false' && z.label === 'Full screen' && !z.onButton, z);
await page.key('t');
await page.key('t');
z = await L();
check('t and t again ends in the Slack view', z.view === 'slack' && !z.zoom && z.chan && z.list, z);

check('no script errors', page.scriptErrors().length === 0, page.scriptErrors());
done();
// page-test: areas=thread,look
