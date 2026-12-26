// What the page says in answer to the reader (toasts.js), in its two
// places. A confirmation (slk.toast(text, 'done'), and slk's own toasts
// about the page's actions, which carry no kind) is a toast in the
// window's top right corner: with a close button, gone by itself (2.5 s;
// slk's own words 4 s), held while the pointer he moved is on the stack,
// one at a time (a later one takes the place of the one that shows, with
// its own time; the same words said again start their time again), 4 px
// under a message's bar that stands in its corner, the keys it names as
// key caps, in one polite live region. No confirmation takes the place
// of slk's word (it goes under it) or, in the key line, of a refusal (it
// waits), and none shows where a menu is open: it is said in the key
// line. Anything
// else (no kind, 'refused', 'failed') shows in the key line: one line,
// the newest only, gone after a few seconds, cut at a word's end when
// the line is narrow. Toasts slk said before the page opened are not
// said again. The slk look draws no toasts in the corner: there a
// confirmation shows in the key line too. The stub plays slk's toasts
// part. Run on lib.mjs's stub and headless Chrome; every name is
// invented.
//
//   node tools/pagetest/toasts.mjs   (tools/page-test.sh runs every check)
import { stub, browser, check, done, sleep, esc, lookOf, confirmed, wholeBreaches } from './lib.mjs';

let toasts = [[1, 'Marked unread.']]; // said before the page opened
let outcomes = []; // [id, state]
let more = null; // slk's answer to the More menu's question
const parts = {
  head: () => '<div class="head-in" data-title="Thread in #kiosk-app"><span class="where">#kiosk-app</span><span class="chan">Thread from Ines Okafor</span></div>',
  thread: () => '<div class="msgs" data-team="T1" data-thread="C1/1.0">' + [['1.0', 'Ines Okafor', 'The kiosk build is up.'], ['2.0', 'Sam Reyes', 'Rolling it out to the Dockside kiosks at noon.']]
    .map(([ts, who, text]) => `<article class="msg" id="m-${ts}"><time class="time">9:41<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">${who}</span></div><div class="body"><p>${text}</p></div></div></article>`).join('') + '</div>',
  box: () => '<div data-team="T1" data-thread="C1/1.0" data-draft="" data-hold="" data-acks="" data-blocked="" data-also="Also send to #kiosk-app"></div>',
  outcomes: () => `<div>${outcomes.map(([id, st]) => `<i data-id="${esc(id)}" data-state="${st}"></i>`).join('')}</div>`,
  more: () => (more ? `<div data-id="${esc(more.id)}" data-message="${esc(more.ts)}" data-pieces="" data-tab="true" data-pane="true" data-own="false"><ul class="pieces"></ul><ul class="links"></ul><ul class="reacted"></ul><ul class="previews"></ul></div>` : ''),
  toasts: () => `<div>${toasts.map(([id, t]) => `<i data-id="${id}">${esc(t)}</i>`).join('')}</div>`,
};
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  // slk answers what the More menu offers; nothing else is asked of it.
  action(b, res) {
    res.statusCode = 202;
    res.end();
    if (b.type !== 'message-more') return;
    more = { id: b.id, ts: b.message };
    outcomes.push([b.id, 'done']);
    s.push('more', 'outcomes');
  },
});
const page = await browser({ width: 1440, height: 900 });
const { js } = page;
await page.open(s.url);
await sleep(600);
const t3 = (await lookOf(page)).look === 't3';
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
const away = () => page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 500, y: 500 });

// T is the key line's word; cards the toasts in the corner, oldest first.
const T = () => js(`(() => {
  const el = document.querySelector('#keyline .toast');
  const box = document.getElementById('box-shell').getBoundingClientRect();
  const r = el?.getBoundingClientRect();
  return { shown: !!el && !el.hidden, text: el?.textContent || '', title: el?.title || '', kind: el?.dataset.kind || '', lines: r ? Math.round(r.height / parseFloat(getComputedStyle(el).lineHeight || 16)) : 0,
    height: r?.height || 0, overBox: !!r && r.height > 0 && r.top < box.bottom && r.bottom > box.top && r.left < box.right && r.right > box.left,
    inKeyline: !!r && r.top >= document.getElementById('keyline').getBoundingClientRect().top - 1 };
})()`);
const cards = () => js(`[...document.querySelectorAll('#toasts > *')].filter((c) => c.getClientRects().length).map((c) => {
  const r = c.getBoundingClientRect();
  const x = c.querySelector('.toast-x');
  const xr = x?.getBoundingClientRect();
  const over = (id) => { const b = document.getElementById(id).getBoundingClientRect(); return b.height > 0 && r.top < b.bottom && r.bottom > b.top && r.left < b.right && r.right > b.left; };
  return { title: c.querySelector('.t b')?.textContent || '', under: c.querySelector('.tt')?.textContent || '', box: [r.left, r.top, r.right, r.bottom].map(Math.round),
    x: x ? { tag: x.tagName, type: x.type, name: x.getAttribute('aria-label'), tab: x.getAttribute('tabindex'), at: [Math.round(xr.left + xr.width / 2), Math.round(xr.top + xr.height / 2)], inside: xr.left >= r.left && xr.right <= r.right && xr.top >= r.top && xr.bottom <= r.bottom } : null,
    overBox: over('box-shell'), overKeyline: over('keyline'), role: c.getAttribute('role') || '', caps: ['.t b kbd', '.tt kbd'].map((k) => [...c.querySelectorAll(k)].map((e) => e.textContent)) };
})`);
const titles = async () => (await cards()).map((c) => c.title);
// bars is the box of each message's bar that shows.
const bars = () => js(`[...document.querySelectorAll('.msg > .acts')].filter((b) => b.getClientRects().length).map((b) => { const r = b.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); })`);
const apart = (a, b) => a[2] <= b[0] || a[0] >= b[2] || a[3] <= b[1] || a[1] >= b[3];
// onText puts the pointer on a message's text, at its left.
const onText = async (id) => {
  const [x, y] = await js(`(() => { const r = document.querySelector('#${id.replace('.', '\\\\.')} .body p').getBoundingClientRect(); return [Math.round(r.left + 20), Math.round(r.top + r.height / 2)]; })()`);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x - 3, y });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await sleep(250);
};

check('a toast slk said before the page opened is not said again', !(await T()).shown && !(await cards()).length, [await T(), await cards()]);

// ---------- slk's own words: a toast ----------
toasts = [...toasts, [2, 'Couldn’t set star: not_allowed.']];
s.push('toasts');
await sleep(300);
if (t3) {
  const [c] = await cards();
  const w = await js('innerWidth');
  check('what slk says about the page\'s action shows as a toast in the window\'s top right corner, under the headers, at most 360 px wide, never over the box or the key line, and not in the key line',
    c?.title === 'Couldn’t set star: not_allowed' && c.box[2] <= w - 8 && c.box[2] >= w - 40 && c.box[1] >= 52 && c.box[1] <= 130 && c.box[2] - c.box[0] <= 361 && !c.overBox && !c.overKeyline && !(await T()).shown, { c, T: await T() });
  check('it has a close button: a real button named "Dismiss", inside its box, no Tab stop', c?.x?.tag === 'BUTTON' && c.x.type === 'button' && c.x.name === 'Dismiss' && c.x.inside && c.x.tab === '-1', c?.x);
  const live = await js(`(() => { const r = document.getElementById('toasts'); return { live: r.getAttribute('aria-live'), role: r.getAttribute('role'), name: r.getAttribute('aria-label'), inner: r.querySelectorAll('[aria-live], [role="status"], [role="alert"]').length }; })()`);
  check('the toasts are one polite live region named "Notifications", so each is announced once', live.live === 'polite' && live.role === 'region' && live.name === 'Notifications' && live.inner === 0, live);
} else {
  const t = await T();
  check('slk: what slk says shows in the key line, under the box, never over it', t.shown && t.text === 'Couldn’t set star: not_allowed.' && t.inKeyline && !t.overBox && !(await cards()).length, t);
}
await page.shot('toasts-1440.png');

s.push('toasts', 'thread');
await sleep(300);
check('the same toast in a new part is not said twice', t3 ? (await titles()).length === 1 : (await js("document.querySelectorAll('#keyline .toast').length")) === 1 && (await T()).text === 'Couldn’t set star: not_allowed.', await confirmed(page));

const first = (await cards())[0]?.box;
const said0 = Date.now();
toasts = [...toasts, [3, 'Images loaded · O to preview.'], [4, 'Marked unread.']];
s.push('toasts');
await sleep(300);
if (t3) {
  const all = await cards();
  check('of two new words of slk\'s only the newest shows, in the place of the one that showed',
    JSON.stringify(all.map((c) => c.title)) === JSON.stringify(['Marked unread']) && all[0].box[0] === first[0] && all[0].box[1] === first[1] && all[0].box[2] === first[2], { all, first });
  // No confirmation takes the place of slk's word, which may be a
  // failure: it goes under it, and a later one takes that one's place.
  await js("(slk.toast('Copied the text', 'done'), 0)");
  const under = await cards();
  await js("(slk.toast('Copied the link to this message', 'done'), 0)");
  const still = await cards();
  await page.shot('toasts-under-slks-word-1440.png');
  check('a confirmation does not take the place of slk\'s word: it goes under it, and a later confirmation takes the confirmation\'s place',
    JSON.stringify(under.map((c) => c.title)) === JSON.stringify(['Marked unread', 'Copied the text']) && JSON.stringify(still.map((c) => c.title)) === JSON.stringify(['Marked unread', 'Copied the link to this message'])
    && still[0].box[1] === first[1] && still[1].box[1] >= still[0].box[3], { under: under.map((c) => [c.title, c.box]), still: still.map((c) => [c.title, c.box]), first });
} else check('slk: of two new toasts the newest shows', (await T()).text === 'Marked unread.', await T());

await away();
await until(async () => !(await confirmed(page)).length, 6000);
const slkStayed = Date.now() - said0;
check('slk\'s words are gone about 4 s after they show', !(await confirmed(page)).length && slkStayed >= 3300 && slkStayed <= 5200, slkStayed);

// ---------- a confirmation of the page's own ----------
if (t3) {
  let t0 = Date.now();
  await js("(slk.toast('Copied the text', 'done'), 0)");
  const shown = await titles();
  await until(async () => !(await cards()).length, 6000);
  const stayed = Date.now() - t0;
  check('a confirmation shows as a toast and goes by itself about 2.5 s later', JSON.stringify(shown) === '["Copied the text"]' && stayed >= 2000 && stayed <= 3400, { shown, stayed });

  // The pointer on it holds it; it goes after the time it had left.
  await js("(slk.toast('Copied the text', 'done'), 0)");
  const held = (await cards())[0];
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: held.box[0] + 40, y: held.box[1] + 12 });
  await sleep(3600);
  const stillThere = (await titles()).length === 1;
  await away();
  t0 = Date.now();
  await until(async () => !(await cards()).length, 6000);
  const after = Date.now() - t0;
  check('the pointer on a toast holds it, and it goes after the time it had left once the pointer leaves', stillThere && after >= 900 && after <= 3400, { stillThere, after });

  // The pointer on the close button shows it lit; a click closes at once.
  await js("(slk.toast('Copied the text', 'done'), 0)");
  const open = (await cards())[0];
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: open.x.at[0], y: open.x.at[1] });
  await sleep(200);
  await page.shot('toasts-close-hover-1440.png');
  await page.click('#toasts .toast-x');
  const closedIn = await until(async () => !(await cards()).length, 400);
  check('its close button takes it away at once', closedIn, await cards());
  await away();

  // A toast that comes under a pointer at rest is not held by it. The
  // pointer rests where the toast comes: where it came the time before,
  // with the pointer there.
  let restAt = [(await js('innerWidth')) - 200, 100];
  let cameUnder = null;
  for (let i = 0; i < 3 && !cameUnder; i++) {
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: restAt[0], y: restAt[1] });
    await sleep(300);
    await js("(slk.toast('Copied the link to this message', 'done'), 0)");
    await sleep(60);
    const c = (await cards())[0];
    if (c && c.box[0] <= restAt[0] && c.box[2] >= restAt[0] && c.box[1] <= restAt[1] && c.box[3] >= restAt[1]) cameUnder = c;
    else {
      await until(async () => !(await cards()).length, 3600);
      if (c) restAt = [c.box[0] + 40, c.box[1] + 10];
    }
  }
  const wentAtRest = await until(async () => !(await cards()).length, 3600);
  check('a toast that comes under a pointer at rest goes by itself all the same', !!cameUnder && wentAtRest, { restAt, cameUnder: cameUnder?.box, left: await titles() });
  await away();

  // The same words while they show: one toast, its time started again.
  await js("(slk.toast('Copied the text', 'done'), 0)");
  await sleep(1500);
  await js("(slk.toast('Copied the text', 'done'), 0)");
  const once = await titles();
  await sleep(1500);
  const again = await titles();
  check('the same words said again while they show make no second toast, and start its time again', JSON.stringify(once) === '["Copied the text"]' && JSON.stringify(again) === '["Copied the text"]', { once, again });
  await until(async () => !(await cards()).length, 6000);

  // One confirmation at a time: a later one takes the place of the one
  // that shows, so the corner never says what a later action made
  // untrue, and its time is its own.
  await js("(slk.toast('Copied the link to this message', 'done'), 0)");
  const one = await cards();
  await sleep(1500);
  t0 = Date.now();
  await js("(slk.toast('Copied the text', 'done'), 0)");
  const two = await cards();
  await page.shot('toasts-replaced-1440.png');
  check('a later confirmation takes the place of the one that shows: one toast, in the same place, that says the later',
    one.length === 1 && two.length === 1 && two[0].title === 'Copied the text' && two[0].box[0] === one[0].box[0] && two[0].box[1] === one[0].box[1] && two[0].box[2] === one[0].box[2], { one, two });
  await until(async () => !(await cards()).length, 6000);
  const lived = Date.now() - t0;
  check('... and it has its own 2.5 s from when it came', lived >= 2000 && lived <= 3400, lived);

  // Two sentences: the first is the title, without its full stop, the
  // rest under it. The keys it names are key caps.
  await js(`(slk.toast(['Marked as ', slk.keyCap('a'), '. Press ', slk.keyCap("'"), ' then ', slk.keyCap('a'), ' to come back here.'], 'done'), 0)`).catch(() => null);
  const marked = (await cards())[0];
  await page.shot('toasts-keys-1440.png');
  check('a toast\'s first sentence is its title, without the full stop, and the rest sits under it', marked?.title === 'Marked as a' && marked.under === "Press ' then a to come back here.", marked);
  check('the keys it names are key caps: "Marked as [a]", "Press [\'] then [a] to come back here."', JSON.stringify(marked?.caps) === JSON.stringify([['a'], ["'", 'a']]), marked?.caps);
  check('no toast covers the reply box or the key line', [...one, ...two, ...(marked ? [marked] : [])].every((c) => !c.overBox && !c.overKeyline), [one, two, marked]);
  await until(async () => !(await cards()).length, 6000);

  // A message's bar that opens where a toast shows: the toast steps down,
  // to 4 px under it, and is back in its place when the bar goes. No
  // message is selected yet; the bar is the one of the message the
  // pointer comes on.
  // The toast lives 2.5 s by the page's clock, and a loaded machine can
  // take longer than that over these steps. So each half is timed on the
  // page's clock (the same words said again start the toast's time
  // again), and a try in which a half took over 2 s proves nothing and is
  // run again.
  const now = () => js('performance.now()');
  let bar;
  for (let tries = 1; tries <= 4; tries++) {
    await away();
    await until(async () => !(await cards()).length && !(await bars()).length, 6000);
    const said = await js("(slk.toast('Copied the text', 'done'), performance.now())");
    await sleep(100);
    const clear = (await cards())[0];
    const noBar = await bars();
    await onText('m-1.0');
    const stepped = (await cards())[0];
    const hoverBar = (await bars())[0];
    const down = (await now()) - said;
    await page.shot('toasts-under-a-hover-bar-1440.png');
    const again = await js("(slk.toast('Copied the text', 'done'), performance.now())");
    await away();
    await until(async () => !(await bars()).length && [undefined, clear?.box[1]].includes((await cards())[0]?.box[1]), 1500);
    const back = (await cards())[0];
    const up = (await now()) - again;
    bar = { clear: clear?.box, noBar, hoverBar, stepped: stepped?.box, back: back?.box, bars: await bars(), tries, late: down > 2000 || up > 2000, ms: [down, up].map(Math.round) };
    if (!bar.late) break;
  }
  check('a bar that opens under a toast (the pointer comes on that message) has the toast step down to 4 px under it',
    !bar.late && !!bar.clear && !bar.noBar.length && !!bar.hoverBar && !!bar.stepped && bar.hoverBar[3] > bar.clear[1] && bar.hoverBar[1] < bar.clear[3] && bar.hoverBar[2] > bar.clear[0] && Math.abs(bar.stepped[1] - (bar.hoverBar[3] + 4)) <= 1, bar);
  check('... and when that bar goes (the pointer leaves the message), the toast is back in its place', !bar.late && !bar.bars.length && !!bar.back && !!bar.clear && bar.back[1] === bar.clear[1], bar);
  await until(async () => !(await cards()).length, 6000);
} else {
  await js("(slk.toast('Copied the text', 'done'), 0)");
  const t = await T();
  check('slk: a confirmation shows in the key line, with the info mark, and no toast in the corner', t.shown && t.title === 'Copied the text' && t.kind === '' && !(await cards()).length, t);
  await js(`(slk.toast(['Marked as ', slk.keyCap('a'), '. Press ', slk.keyCap("'"), ' then ', slk.keyCap('a'), ' to come back here.'], 'done'), 0)`).catch(() => null);
  check('slk: a confirmation that names keys shows its words in the key line', (await T()).title === "Marked as a. Press ' then a to come back here.", await T());
  // A confirmation waits for a refusal on the line to go.
  await js("(slk.toast('slk cannot settle a thread it is still reading.', 'refused'), slk.toast('Copied the text', 'done'), 0)");
  const waits = await T();
  const came = await until(async () => (await T()).title === 'Copied the text', 6000);
  check('slk: a confirmation does not take a refusal\'s place in the key line: it shows when the refusal has gone', waits.kind === 'refused' && waits.title === 'slk cannot settle a thread it is still reading.' && came, { waits, now: await T() });
}

// ---------- the key line's word: a refusal, a failure, a hint ----------
await js("(slk.toast('The page moved. Click again.'), 0)");
let t = await T();
check('words with no kind show in the key line, one line, under the box, never over it, and in no toast', t.shown && t.title === 'The page moved. Click again.' && t.kind === '' && t.inKeyline && !t.overBox && !(await cards()).length, { t, cards: await cards() });
// Its words clip at their own box, so the box must hold a g's tail. In
// the slk look the box is as tall as the type and the tails clip; that
// look is left as it is.
if (t3) {
  const words = await js(`(() => { const w = document.querySelector('#keyline .toast > span'); return { height: w.getBoundingClientRect().height, size: parseFloat(getComputedStyle(w).fontSize) }; })()`);
  check('the key line\'s word has room for its descenders', words.height >= 1.25 * words.size, words);
}
await js("(slk.toast('slk cannot settle a thread it is still reading.', 'refused'), 0)");
t = await T();
check('a refusal shows in the key line, marked, the newest word only', t.shown && t.title === 'slk cannot settle a thread it is still reading.' && t.kind === 'refused' && !(await cards()).length, t);
await sleep(4300);
check('it is gone after a few seconds', !(await T()).shown, await T());

await js("slk.toast('Unknown command: frob.')");
check('slk.toast shows words the same way', (await T()).text === 'Unknown command: frob.', await T());

await page.size(760, 900);
const long = 'Tab labeling not configured (herdr.tab_name_model + a key or the ant login).';
await js(`(slk.toast(${JSON.stringify(long)}, 'failed'), 0)`);
await sleep(300);
t = await T();
check('at 760 px a long word keeps to one line in the key line', t.shown && t.height <= 20 && t.inKeyline && !t.overBox, t);
// It is cut at a word's end, as the banner's quotes are, never inside a
// word, and its title keeps it whole.
const cut = await js("(() => { const w = document.querySelector('#keyline .toast > span'); return { text: w.textContent, fits: w.scrollWidth <= w.clientWidth, title: w.parentElement.title }; })()");
check('at 760 px a long word is cut at a word\'s end, with its words whole in its title', cut.fits && cut.text.endsWith('…') && cut.text.length > 1 && long.startsWith(cut.text.slice(0, -1)) && /[\s,;:.]/.test(long[cut.text.length - 1]) && cut.title === long, cut);
// ... and leaves the keys room: with a message selected, three or more
// of its keys still show beside it.
await page.asReader("(() => { select(document.getElementById('m-1.0')); slk.keyline(); })()");
const keys = await js("[...document.getElementById('hints').children].filter((h) => h.getClientRects().length && h.getBoundingClientRect().right <= document.querySelector('#keyline .toast').getBoundingClientRect().left + 1).map((h) => h.textContent.trim())");
check('at 760 px a long word leaves the hints room for three keys', keys.length >= 3 && (await T()).shown, keys);
await page.shot('toasts-760.png');

// A short word there is cut the same way when the keys leave it no room
// (at 760 px, beside a selected message's keys): its title keeps it
// whole.
await js("(slk.toast('Unknown command: frob.'), 0)");
t = await T();
check('slk.toast shows other words the same way: whole in the title, cut to the room the keys leave', t.shown && t.title === 'Unknown command: frob.' && (t.text === t.title || (t.text.endsWith('…') && t.title.startsWith(t.text.slice(0, -1)))), t);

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

// ---------- clear of the bars ----------
// At 760 px the first message's bar stands in the toasts' corner. It is
// selected, so its bar shows; then the pointer comes on the second
// message, whose bar shows in its stead.
if (t3) {
  await away();
  await sleep(300);
  await js("(slk.toast('Copied the text', 'done'), 0)");
  await sleep(100);
  let c = (await cards())[0];
  const selBar = (await bars())[0];
  await page.shot('toasts-under-the-selected-bar-760.png');
  check('a toast starts 4 px under the selected message\'s bar where that bar stands in its corner', !!selBar && !!c && (await bars()).length === 1 && selBar[2] > c.box[0] && Math.abs(c.box[1] - (selBar[3] + 4)) <= 1, { toast: c?.box, selBar });
  // The rule every screenshot is read for (lib.mjs, WHOLE), on a
  // stand-in for each toast the page has: over the selected message's
  // bar it is a breach, 4 px under the bar, over the message, it is not.
  for (const [kind, set] of [['#pn-toast', "d.id = 'pn-toast'"], ['.toast', "d.className = 'toast'"], ['.toast-card', "d.className = 'toast-card'"]]) {
    const found = [];
    for (const top of [selBar[1] + 2, selBar[3] + 4]) {
      await js(`(() => { const d = document.createElement('div'); ${set}; d.style.cssText = 'position:fixed;left:${selBar[0] + 2}px;top:${top}px;width:60px;height:20px'; window.__standIn = document.body.appendChild(d); })()`);
      found.push((await wholeBreaches(page)).map((f) => f.breach).filter((f) => f.startsWith(`toast: div${kind} `) && !f.includes(' in #')));
      await js('(window.__standIn.remove(), 0)');
    }
    check(`the whole-or-gone rule fails a toast (${kind}) over the selected message's bar, and passes one 4 px under the bar, over the message`,
      JSON.stringify(found[0]) === JSON.stringify([`toast: div${kind} lies over the selected message's bar`]) && !found[1].length, found);
  }
  await onText('m-2.0');
  await js("(slk.toast('Copied the text', 'done'), 0)");
  await sleep(100);
  c = (await cards())[0];
  const both = await bars();
  await page.shot('toasts-under-the-pointer-bar-760.png');
  check('when the bar of the message under the pointer shows in its stead, the toast is clear of that bar too',
    both.length === 1 && !!selBar && JSON.stringify(both[0]) !== JSON.stringify(selBar) && !!c && apart(c.box, both[0]), { toast: c?.box, selBar, bar: both });
  await away();
}

// ---------- never where a menu is open ----------
// The More menu of the selected first message opens under its bar, where
// the toast showed. A confirmation that comes then is said in the key
// line; there it waits for a refusal to go; and the menu opened where a
// toast shows takes the toast away.
if (t3) {
  const layers = () => js(`slk.layers.filter((l) => l.open() && l.el?.()).map((l) => { const r = l.el().getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); })`);
  await until(async () => !(await cards()).length && !(await T()).shown, 9000);
  await js("(slk.toast('Copied the text', 'done'), 0)");
  await sleep(100);
  const corner = (await cards())[0]?.box;
  await until(async () => !(await cards()).length, 6000);
  await page.key('M');
  await until(async () => (await layers()).length === 1);
  await sleep(300);
  const menu = (await layers())[0];
  await js("(slk.toast('Copied the text', 'done'), 0)");
  await sleep(100);
  let line = await T();
  await page.shot('toasts-with-a-menu-open-760.png');
  check('a confirmation that comes where an open menu stands shows no toast: it is said in the key line',
    !!menu && !!corner && !apart(menu, corner) && !(await cards()).length && line.shown && line.title === 'Copied the text' && line.kind === '', { menu, corner, cards: await cards(), line });
  await js("(slk.toast('slk cannot settle a thread it is still reading.', 'refused'), slk.toast('Copied the link to this message', 'done'), 0)");
  line = await T();
  const came = await until(async () => (await T()).title === 'Copied the link to this message', 6000);
  check('in the key line a confirmation does not take a refusal\'s place: it shows when the refusal has gone', line.kind === 'refused' && line.title === 'slk cannot settle a thread it is still reading.' && came && !(await cards()).length, { line, now: await T() });
  await page.key('Escape');
  await until(async () => !(await layers()).length && !(await T()).shown, 9000);
  await js("(slk.toast('Copied the text', 'done'), 0)");
  await sleep(100);
  const before = (await cards()).length;
  await page.key('M');
  await until(async () => (await layers()).length === 1);
  await sleep(200);
  check('a menu opened where a toast shows takes the toast away', before === 1 && !(await cards()).length && !(await T()).shown, { before, cards: await cards(), line: await T() });
  await page.key('Escape');
}
check('nothing was asked of slk but what the More menu offers', s.posts.every((p) => p.type === 'message-more'), s.posts);
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=sidebar,keyline
