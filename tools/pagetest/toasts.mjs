// slk's toasts about the page's actions (toasts.js): each new one shows
// once in the key line, one line, and goes after a few seconds; toasts
// slk said before the page opened are not said again. The stub plays
// slk's toasts part. Run on lib.mjs's stub and headless Chrome; every
// name is invented.
//
//   node tools/pagetest/toasts.mjs   (tools/page-test.sh runs every check)
import { stub, browser, check, done, sleep, esc, lookOf } from './lib.mjs';

let toasts = [[1, 'Marked unread.']]; // said before the page opened
const parts = {
  head: () => '<div class="head-in" data-title="Thread in #kiosk-app"><span class="where">#kiosk-app</span><span class="chan">Thread from Ines Okafor</span></div>',
  thread: () => '<div class="msgs" data-team="T1" data-thread="C1/1.0"><article class="msg" id="m-1.0"><time class="time">9:41<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Ines Okafor</span></div><div class="body"><p>The kiosk build is up.</p></div></div></article></div>',
  box: () => '<div data-team="T1" data-thread="C1/1.0" data-draft="" data-hold="" data-acks="" data-blocked="" data-also="Also send to #kiosk-app"></div>',
  outcomes: () => '<div></div>',
  toasts: () => `<div>${toasts.map(([id, t]) => `<i data-id="${id}">${esc(t)}</i>`).join('')}</div>`,
};
const s = await stub({ part: (n) => parts[n]?.(), parts: Object.keys(parts) });
const page = await browser({ width: 1440, height: 900 });
const { js } = page;
await page.open(s.url);
await sleep(600);

const T = () => js(`(() => {
  const el = document.querySelector('#keyline .toast');
  const box = document.getElementById('box-shell').getBoundingClientRect();
  const r = el?.getBoundingClientRect();
  return { shown: !!el && !el.hidden, text: el?.textContent || '', lines: r ? Math.round(r.height / parseFloat(getComputedStyle(el).lineHeight || 16)) : 0,
    height: r?.height || 0, overBox: !!r && r.height > 0 && r.top < box.bottom && r.bottom > box.top && r.left < box.right && r.right > box.left,
    inKeyline: !!r && r.top >= document.getElementById('keyline').getBoundingClientRect().top - 1 };
})()`);

check('a toast slk said before the page opened is not said again', !(await T()).shown, await T());

toasts = [...toasts, [2, 'Couldn’t set star: not_allowed.']];
s.push('toasts');
await sleep(300);
let t = await T();
check('a new toast shows in the key line, under the box, never over it', t.shown && t.text === 'Couldn’t set star: not_allowed.' && t.inKeyline && !t.overBox, t);
// Its words clip at their own box, so the box must hold a g's tail. In
// the slk look the box is as tall as the type and the tails clip; that
// look is left as it is.
if ((await lookOf(page)).look === 't3') {
  const words = await js(`(() => { const w = document.querySelector('#keyline .toast > span'); return { height: w.getBoundingClientRect().height, size: parseFloat(getComputedStyle(w).fontSize) }; })()`);
  check('the toast\'s words have room for their descenders', words.height >= 1.25 * words.size, words);
}
await page.shot('toasts-1440.png');

s.push('toasts', 'thread');
await sleep(300);
check('the same toast in a new part is not said twice', (await js("document.querySelectorAll('#keyline .toast').length")) === 1 && (await T()).text === 'Couldn’t set star: not_allowed.');

toasts = [...toasts, [3, 'Images loaded · O to preview.'], [4, 'Marked unread.']];
s.push('toasts');
await sleep(300);
check('of two new toasts the newest shows', (await T()).text === 'Marked unread.', await T());

await sleep(4300);
check('it is gone after a few seconds', !(await T()).shown, await T());

await js("slk.toast('Unknown command: frob.')");
check('slk.toast shows words the same way', (await T()).text === 'Unknown command: frob.', await T());

await page.size(760, 900);
toasts = [...toasts, [5, 'Tab labeling not configured (herdr.tab_name_model + a key or the ant login).']];
s.push('toasts');
await sleep(300);
t = await T();
check('at 760 px a long toast keeps to one line in the key line', t.shown && t.height <= 20 && t.inKeyline && !t.overBox, t);
// It is cut at a word's end, as the banner's quotes are, never inside a
// word, and its title keeps it whole.
const long = 'Tab labeling not configured (herdr.tab_name_model + a key or the ant login).';
const cut = await js("(() => { const w = document.querySelector('#keyline .toast > span'); return { text: w.textContent, fits: w.scrollWidth <= w.clientWidth, title: w.parentElement.title }; })()");
check('at 760 px a long toast is cut at a word\'s end, with its words whole in its title', cut.fits && cut.text.endsWith('…') && cut.text.length > 1 && long.startsWith(cut.text.slice(0, -1)) && /[\s,;:.]/.test(long[cut.text.length - 1]) && cut.title === long, cut);
// ... and leaves the keys room: with a message selected, three or more
// of its keys still show beside it.
await page.asReader("(() => { select(document.getElementById('m-1.0')); slk.keyline(); })()");
const keys = await js("[...document.getElementById('hints').children].filter((h) => h.getClientRects().length && h.getBoundingClientRect().right <= document.querySelector('#keyline .toast').getBoundingClientRect().left + 1).map((h) => h.textContent.trim())");
check('at 760 px a long toast leaves the hints room for three keys', keys.length >= 3 && (await T()).shown, keys);
await page.shot('toasts-760.png');

// A toast takes room from the hints: one that shows takes whole hints
// off the line, never part of one, and they are back when it goes, also
// when the line was drawn while it showed.
const hints = () => js(`(() => {
  const h = document.getElementById('hints');
  const right = h.getBoundingClientRect().right;
  const all = [...h.children].filter((c) => c.getClientRects().length);
  return { n: all.length, cut: all.filter((c) => c.getBoundingClientRect().right > right + 1).map((c) => c.textContent.trim()) };
})()`);
await sleep(4300);
await page.asReader('slk.keyline()');
const rest = await hints();
await js(`slk.toast(${JSON.stringify(long)}, 'refused')`); // as the page says a refusal: no part of slk's comes with it
await sleep(100);
const beside = await hints();
check('a toast that shows takes whole hints off the key line: no hint left is cut part-way', (await T()).shown && beside.n < rest.n && !beside.cut.length && !rest.cut.length, { rest, beside });
await page.asReader('slk.keyline()');
await sleep(4300);
const after = await hints();
check('when the toast goes, the hints it took are back, also when the line was drawn while it showed', !(await T()).shown && after.n === rest.n && !after.cut.length, { rest, after });
check('nothing was sent to slk', !s.posts.length, s.posts);
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
