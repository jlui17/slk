// A press lands on what he pressed: from pointerdown to the end of the
// press the page makes no layout change of its own that his focus or blur
// causes (page.js, slk.afterPress; box.js fits a box that took or let go
// of the cursor once the press ends). The press ends at the click,
// auxclick or contextmenu after its pointerup (a touch's comes a task
// later), at a pointercancel, and at his window's blur or the page
// hidden.
// - From his box, which holds three lines and so shrinks once it lets go
//   of the cursor, he presses with the mouse (and taps with a finger,
//   PB_FINGER=1) on each kind of thing in each column (a link, a button, a reaction, a
//   message's text, a file, an image), from the message box and from the
//   reply box. The click's target is what the pointerdown was on, and a
//   click on a link is left to the browser (the check stops it there, so
//   no tab opens).
// - Into each box, with the cursor elsewhere, he presses each button and
//   a pen (and a finger): the box stays where it was until the press ends,
//   then takes its shape with the cursor in it; a left press puts the
//   caret in it, and a right press is refused nowhere and its context
//   menu is the browser's.
// - Each button and a pen (and a finger) pressed and not let go, then another tab
//   comes to the front (his window's blur, then the page hidden): the
//   press has ended at the blur.
// - A key dropped during a press over a layer, then another tab in front
//   with no keyup: the same key later acts.
// Invented content.
import { check, page, reset, caughtUp } from './holdwalk/table.mjs';
import { js, sel, P, state, s, blur, layers } from './layers/setup.mjs';
import { done, sleep, windowAway } from './lib.mjs';

const CHAN_BOX = '#col-chan textarea';
// The channel gets a message with images and their files, and the thread
// one with a reaction, so each column has every kind.
state.extra = {
  channel: '<article class="msg" id="c-1764944000.000100"><time class="time" title="Today">1:20<span class="ampm">PM</span></time><div class="main"><div class="who"><span class="name">Rowan Ashby</span></div><div class="body"><p>The Pier 9 screens again.</p>'
    + '<figure><div class="shot"><img src="img/F1-360" width="360" height="240" alt="pier9-payment.png" loading="lazy" data-full="F1-preview-orig" data-file="file-F1"></div><figcaption><a class="dl" href="file/file-F1" download="pier9-payment.png" title="Download">pier9-payment.png</a></figcaption></figure></div></div></article>',
  thread: '<article class="msg" id="m-1796293900.000100"><time class="time" title="Today">10:32<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Ines Okafor</span></div><div class="body"><p>Thanks, that is the one.</p>'
    + '<div class="reacts"><button type="button" class="react" data-emoji="eyes" title=":eyes:" aria-pressed="false"><span class="emoji">👀</span>1</button></div></div></div></article>',
};
s.push('channel', 'thread');
await caughtUp();
const starts = {
  'the message box': async () => { await page.click(CHAN_BOX); },
  'the reply box': async () => { await sel(`m-${P}`); await page.click('#box'); },
};
const kinds = {
  'a link': '.body a[href^="http"]',
  'a button': 'button:not(.react)',
  'a reaction': 'button.react',
  'a file': 'a[href^="file/"]',
  'an image': 'img',
  "a message's text": '.body p',
};
// watch records, after every listener of the page, what his pointerdown
// was on and what his click went to, and stops a link's navigation once
// it has seen whether the page left it to the browser.
const watch = () => js(`(window.__press || (window.__press = {}, addEventListener('pointerdown', (e) => { window.__press = { down: e.target }; }, true), addEventListener('click', (e) => {
  const p = window.__press;
  p.click = e.target;
  const a = e.target.closest?.('a[href]');
  if (a) { p.link = { prevented: e.defaultPrevented }; e.preventDefault(); }
})), 0)`);
const seen = () => js(`(() => { const p = window.__press || {}; const name = (el) => el ? el.tagName + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : '') + ' in ' + (el.closest?.('[id]')?.id || '') : ''; return JSON.stringify({ down: name(p.down), click: name(p.click), same: !!p.down && p.down === p.click, link: p.link || null }); })()`);
// at is the first element of kind in col that shows, on top, in the
// window: its point. reveal scrolls the first one to the column's middle
// when none shows (one drawn, not a hidden bar's).
const at = (col, q) => js(`(() => { for (const e of document.querySelectorAll(${JSON.stringify(`${col} article.msg ${q}`)})) { const r = e.getBoundingClientRect(); const x = Math.round(r.left + Math.min(12, r.width / 2)), y = Math.round(r.top + Math.min(8, r.height / 2)); if (r.width && y > 40 && y < innerHeight - 40 && e.contains(document.elementFromPoint(x, y))) return [x, y]; } return null; })()`);
const reveal = (col, q) => js(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(`${col} article.msg ${q}`)})].find((x) => x.getBoundingClientRect().width); if (!e) return false; e.scrollIntoView({ block: 'center' }); return true; })()`);
const tidy = async () => {
  for (let i = 0; i < 3 && ((await js('slk.holding()')) || (await js('slk.layers.some((l) => l.open())'))); i++) { await page.endHold(); await page.key('Escape'); await sleep(150); }
};

// tap touches xy with one finger (down with up false), as a phone does.
const tap = async (xy, { up = true } = {}) => {
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  await page.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: xy[0], y: xy[1] }] });
  if (!up) return;
  await sleep(80);
  await page.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(150);
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
};
const ups = async () => {
  await page.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }).catch(() => {});
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
};
// The ways he presses, with the mouse's buttons and a pen; a finger too
// with PB_FINGER=1 (the reader uses a mouse).
const finger = process.env.PB_FINGER === '1' ? ['touch'] : [];
const BUTTONS = { left: ['left', 1, 'mouse'], middle: ['middle', 4, 'mouse'], right: ['right', 2, 'mouse'], pen: ['left', 1, 'pen'] };
const mouse = (type, xy, way, buttons) => page.cdp('Input.dispatchMouseEvent', { type, x: xy[0], y: xy[1], button: BUTTONS[way][0], buttons, clickCount: 1, pointerType: BUTTONS[way][2] });
const pressWith = async (way, xy, { up = true } = {}) => {
  if (way === 'touch') return tap(xy, { up });
  await mouse('mousePressed', xy, way, BUTTONS[way][1]);
  if (!up) return;
  await sleep(80);
  await mouse('mouseReleased', xy, way, 0);
};
const toasts = () => js('(window.__toasts = [], window.__toastOwn || (window.__toastOwn = slk.toast, slk.toast = (...a) => (window.__toasts.push(String(a[0])), window.__toastOwn(...a))), 0)');

const bad = [];
const skipped = [];
let cells = 0;
let shrinks = 0;
for (const [sn, start] of Object.entries(starts)) {
  for (const col of ['#channel', '#thread']) {
    for (const [kn, q] of Object.entries(kinds)) for (const way of ['left', ...finger]) {
      const cell = `from ${sn}, ${kn} in the ${col.slice(1)}, ${way === 'touch' ? 'a finger' : 'the mouse'}`;
      try {
        await reset({ thread: true });
        await start();
        await caughtUp();
        await page.endHold();
        await page.type('one');
        for (const w of ['two', 'three']) {
          await page.key('Enter', { shift: true });
          await page.type(w);
        }
        await sleep(200);
        await watch();
        let xy = await at(col, q);
        // The page takes no click on what moved under the pointer in the
        // last 400 ms (page.js): he waits after the scroll.
        if (!xy && (await reveal(col, q))) {
          await sleep(500);
          xy = await at(col, q);
        }
        if (!xy) { skipped.push(`${cell}: none shows`); continue; }
        const boxH = await js('Math.round(document.activeElement.getBoundingClientRect().height)');
        // He aims: the pointer rests there as a reader's does.
        await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: xy[0], y: xy[1] });
        await sleep(500);
        await pressWith(way, xy);
        await sleep(300);
        await caughtUp();
        const got = JSON.parse(await seen());
        const after = await js(`Math.round(document.querySelector(${JSON.stringify(sn === 'the message box' ? CHAN_BOX : '#box')})?.getBoundingClientRect().height || 0)`);
        if (after < boxH) shrinks++;
        cells++;
        if (!got.same) bad.push([cell, `pressed ${got.down}, the click went to ${got.click || 'nothing'}`]);
        else if (kn === 'a link' && got.link?.prevented !== false) bad.push([cell, `the click on the link was not left to the browser: ${JSON.stringify(got.link)}`]);
      } catch (e) {
        bad.push([cell, String(e).slice(0, 200)]);
      }
      await tidy();
    }
  }
}
console.log('INFO', JSON.stringify({ cells, shrinks, skipped }));
check(`a press or a tap from his box lands on what he pressed, though the box shrinks once it lets go of the cursor, and a link is left to the browser (${cells} cells, the box shrank after ${shrinks})`, !bad.length && cells === Object.keys(starts).length * 2 * Object.keys(kinds).length * (1 + finger.length) && !skipped.length && shrinks >= cells / 2, { bad, skipped });

// ---------- Into a box ----------
// rec records the box's top and height at his pointerdown and at each
// event of the press after it, once the page's listeners ran, and whether
// a contextmenu reached the window with its default left to the browser.
const boxes = { 'the message box': CHAN_BOX, 'the reply box': '#box' };
const rec = (q) => js(`(() => { const b = () => { const r = document.querySelector(${JSON.stringify(q)}).getBoundingClientRect(); return [Math.round(r.top), Math.round(r.height)]; }; window.__box = { at: [], menu: null }; if (!window.__boxRec) { window.__boxRec = 1; for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'auxclick', 'contextmenu']) addEventListener(t, (e) => window.__box.at.push([t, ...window.__boxOf()]), true); addEventListener('contextmenu', (e) => { window.__box.menu = { prevented: e.defaultPrevented }; e.preventDefault(); }); } window.__boxOf = b; return 0; })()`);
const intoBad = [];
let intoCells = 0;
for (const [bn, q] of Object.entries(boxes)) {
  // The box's place and size with the cursor in it, given by a key.
  await reset({ thread: true });
  await caughtUp();
  await page.endHold();
  await page.asReader(`(document.querySelector(${JSON.stringify(q)}).focus(), 0)`);
  await sleep(300);
  const withCursor = JSON.parse(await js(`JSON.stringify((() => { const r = document.querySelector(${JSON.stringify(q)}).getBoundingClientRect(); return [Math.round(r.top), Math.round(r.height)]; })())`));
  for (const way of [...Object.keys(BUTTONS), ...finger]) {
    const cell = `${bn}, ${way}`;
    try {
      await reset({ thread: true });
      await caughtUp();
      await page.endHold();
      await blur();
      await sleep(200);
      await toasts();
      await rec(q);
      const was = JSON.parse(await js(`JSON.stringify(window.__boxOf())`));
      const xy = await js(`(() => { const r = document.querySelector(${JSON.stringify(q)}).getBoundingClientRect(); return [Math.round(r.left + 40), Math.round(r.top + r.height / 2)]; })()`);
      await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: xy[0], y: xy[1] });
      await sleep(500);
      await pressWith(way, xy);
      await sleep(400);
      await caughtUp();
      const got = JSON.parse(await js(`JSON.stringify({ box: window.__box, now: window.__boxOf(), focused: document.activeElement === document.querySelector(${JSON.stringify(q)}), caret: document.activeElement === document.querySelector(${JSON.stringify(q)}) && document.activeElement.selectionStart !== null, toasts: window.__toasts })`));
      intoCells++;
      const down = got.box.at.find((a) => a[0] === 'pointerdown');
      const last = got.box.at.at(-1);
      const why = [];
      if (!down) why.push('no pointerdown seen');
      else if (last[1] !== down[1] || last[2] !== down[2]) why.push(`the box moved during the press: ${JSON.stringify(got.box.at)}`);
      if (got.toasts.length) why.push(`toasts ${JSON.stringify(got.toasts)}`);
      if (['left', 'pen', 'touch'].includes(way) && !got.caret) why.push('no caret in the box');
      if (way === 'right' && got.box.menu?.prevented !== false) why.push(`the context menu was not the browser's: ${JSON.stringify(got.box.menu)}`);
      // Once the press ended the box with the cursor in it is where and
      // as a key that gives it the cursor leaves it.
      if (got.focused && JSON.stringify(got.now) !== JSON.stringify(withCursor)) why.push(`the box has the cursor at ${JSON.stringify(got.now)}, where a key puts it at ${JSON.stringify(withCursor)} (without it ${JSON.stringify(was)})`);
      console.log('INFO', JSON.stringify({ cell, focused: got.focused, was, now: got.now, withCursor, at: got.box.at }));
      if (why.length) intoBad.push([cell, ...why]);
    } catch (e) {
      intoBad.push([cell, String(e).slice(0, 200)]);
    }
    await tidy();
  }
}
check(`a press or a tap into a box with the cursor elsewhere leaves the box where it was until the press ends, then the box takes its shape with the cursor; a left press, a pen and a finger put the caret in it, a right press is refused nowhere and its context menu is the browser's (${intoCells} cells)`, !intoBad.length && intoCells === 2 * (Object.keys(BUTTONS).length + finger.length), intoBad);

// ---------- A press not let go ----------
// He presses on a message's text and does not let go; what waits for the
// press's end (slk.afterPress) waits, then another tab comes to the front
// (lib's windowAway: his window's blur, then the page hidden): the press
// ended, at the blur itself.
const endBad = [];
let endCells = 0;
for (const way of [...Object.keys(BUTTONS), ...finger]) {
  const cell = `${way}, then another tab in front`;
  try {
    await reset({ thread: true });
    await caughtUp();
    await page.endHold();
    const xy = await at('#channel', '.body p');
    if (!xy) throw new Error('no message text shows');
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: xy[0], y: xy[1] });
    await sleep(500);
    await pressWith(way, xy, { up: false });
    await sleep(100);
    await js('(window.__ended = false, slk.afterPress(() => { window.__ended = true; }), 0)');
    await sleep(200);
    const during = await js('window.__ended');
    const { atBlur, seen: after } = await windowAway(page, js, async () => { await sleep(300); return js('window.__ended'); });
    if (way === 'touch') await ups();
    else await mouse('mouseReleased', xy, way, 0);
    endCells++;
    if (during || !after || atBlur[0] !== false) endBad.push([cell, `ended while down ${during}, ended with the tab in front ${after}, his press on at the window's blur ${JSON.stringify(atBlur)}`]);
  } catch (e) {
    endBad.push([cell, String(e).slice(0, 200)]);
  }
  await tidy();
}
check(`a press not let go ends at his window's blur as another tab comes to the front, whichever the button or a finger (${endCells} cells)`, !endBad.length && endCells === Object.keys(BUTTONS).length + finger.length, endBad);

// A key dropped during a press over a layer (page.js, droppedKey), then
// another tab in front (lib's windowAway) with no keyup for it: the same key
// on a button later clicks it (Space clicks at its keyup), and nothing
// holds.
const keyBad = [];
{
  await reset({ thread: true });
  await caughtUp();
  await page.endHold();
  await layers.find((l) => l.name === 'more').open();
  await caughtUp();
  const xy = await at('#thread', '.body p');
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: xy[0], y: xy[1] });
  await sleep(500);
  await mouse('mousePressed', xy, 'left', 1);
  await sleep(80);
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ', unmodifiedText: ' ' });
  await sleep(80);
  await windowAway(page, js);
  await mouse('mouseReleased', xy, 'left', 0);
  await sleep(300);
  await caughtUp();
  await tidy();
  await page.asReader("(document.querySelector('#thread button.react').focus(), 0)");
  await js("(window.__clicked = 0, document.querySelector('#thread button.react').addEventListener('click', () => window.__clicked++), 0)");
  await page.key(' ');
  await sleep(200);
  const clicked = await js('window.__clicked');
  if (clicked !== 1) keyBad.push(`Space on the reaction after the dropped Space and the page hidden clicked it ${clicked} times${await js('slk.holding()') ? `, under a hold: ${(await page.banner())?.text?.slice(0, 120)}` : ''}`);
}
check('a key dropped during a press, its keyup lost while the page was hidden, acts the next time it is pressed', !keyBad.length, keyBad);
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
