// The thread at full screen (zoom.js): t and the thread header's button
// fill the page with the thread and go back; closing the thread ends it;
// the hidden channel is not reported seen. Run on lib.mjs's stub and
// headless Chrome; every person and message is invented.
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
  // The room the zoom may fill: the window less the pinned sidebar, which
  // the t3 look keeps at the left (look-t3-pinned.css).
  const pinned = document.getElementById('pinned');
  const room = Math.round(innerWidth - (pinned.getClientRects().length ? pinned.getBoundingClientRect().right : 0));
  return { zoom: document.getElementById('frame').classList.contains('thread-zoom'), list: vis('#list'), chan: vis('#col-chan'), main: w('#col-main'), room,
    content: w('#thread'), box: vis('#compose'), where: vis('#head .where') ? document.querySelector('#head .where').textContent : '',
    button: document.querySelector('#head .zoom')?.getAttribute('aria-pressed') || '', col: slk.col?.id, keyline: document.getElementById('hints').textContent };
})()`);
const lastLook = () => s.looks.at(-1)?.seen || [];
check('the thread is open beside the channel at 1440', !(await L()).zoom && (await L()).chan && (await L()).list, await L());
check('the thread header has the button, not pressed', (await L()).button === 'false');
await page.js('stream.scrollTop = stream.scrollHeight; chanStream.scrollTop = chanStream.scrollHeight');
await page.key('G');
check('both columns count as seen before the zoom', await until(() => lastLook().includes('C1/') && lastLook().includes(`C1/${P}`)), lastLook());
await page.key('t');
let z = await L();
check('t fills the page with the thread, right of the pinned sidebar in the t3 look: no list, no channel column', z.zoom && !z.list && !z.chan && z.main === z.room, z);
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
check('at 760 t hides the list and shows the thread alone, right of the pinned sidebar in the t3 look', z.zoom && !z.list && !z.chan && z.main === z.room && z.box && z.where === '#kiosk-app', z);
await shot('zoom-760.png');
await page.key('t');
// P1.5: under 900 px the t3 look's Slack view shows the pinned sidebar and
// one column, the keyboard's (spec 8): Slack's list shows while the
// keyboard is in it, and here it is in the thread.
const narrowSlack = await page.js("document.documentElement.dataset.look === 't3' && frameEl.dataset.view === 'slack' && !!document.getElementById('pinned').getClientRects().length");
check('and t comes back', !(await L()).zoom && (narrowSlack ? (await L()).main > 0 : (await L()).list), await L());

check('no script errors', page.scriptErrors().length === 0, page.scriptErrors());
done();
