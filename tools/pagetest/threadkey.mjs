// Ctrl+] (threadkey.js) closes the thread the page shows, as q does and
// as Ctrl+] does in slk; with no thread it asks nothing. Run on lib.mjs's
// stub and headless Chrome; every person and message is invented.
//
//   node tools/pagetest/threadkey.mjs   (tools/page-test.sh runs every check)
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
await page.open(s.url);
await sleep(600);
const ctrlBracket = async () => {
  await page.seen(); // the reader presses once he has seen what slk changed
  for (const type of ['rawKeyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key: ']', code: 'BracketRight', windowsVirtualKeyCode: 221, modifiers: 2 });
};
const until = async (fn, ms = 2000) => {
  for (let t = 0; t < ms; t += 25) {
    if (await fn()) return true;
    await sleep(25);
  }
  return false;
};

await ctrlBracket();
check('Ctrl+] asks slk to close the thread the page shows, as q does', await until(() => s.posts.length === 1) && s.posts[0].type === 'close-thread' && s.posts[0].channel === 'C1' && s.posts[0].thread === P && s.posts[0].team === 'T1', s.posts);
check('the thread closes once slk has', await until(() => page.js("document.querySelector('#thread .empty') !== null")));
await ctrlBracket();
await sleep(200);
check('with no thread open it asks nothing, and opens none', s.posts.length === 1, s.posts);
// The reader's own click into the box and out of it (page.asReader): the
// keys go where he leaves them.
await page.asReader("document.querySelector('#col-chan textarea').focus()");
state.open = true;
s.push('head', 'thread', 'box');
await sleep(300);
// slk opened the thread on its own, which moved its place: the keys hold,
// and he goes on (back in the box).
await page.endHold();
await ctrlBracket();
await sleep(200);
check('in a field it does nothing', s.posts.length === 1, s.posts);
await page.asReader('document.activeElement.blur()');
await page.key('?');
const row = await page.js("[...document.querySelectorAll('.allkeys .row')].map((r) => r.textContent).find((t) => t.includes('Close thread')) || ''");
check('All keys gives q and Ctrl+] one row', row.includes('q') && row.includes('Ctrl+]'), row);
check('no script errors', page.scriptErrors().length === 0, page.scriptErrors());
done();
