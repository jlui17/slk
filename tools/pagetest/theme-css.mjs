// A theme file's css (themes.js, pagethemes.go): the page keeps its
// decorations, a picture on the thread's box (::before or ::after of
// [data-chat-composer-form]) and its animation, and drops everything
// else. With a css theme chosen the picture shows on the thread's reply
// box, in the Slack view and the thread view, and not on the channel's;
// another theme takes it away; T3 Code's selector for "the
// agent works" follows the open thread's Working state and its Claude
// Code session; an empty thread matches T3 Code's no-rows rule; the
// picture moves nothing and holds no press. Each attack theme carries the
// same picture and one thing the filter refuses: the picture shows, and
// the page is as it was under a theme with no css (every control in its
// place, shown, taking the press), and no request left the page: an
// @import and a url() with a network address fetch nothing (the attacks
// d-http and f-import, and the last row). Default, a built-in palette
// and a theme file with no css adopt no sheet, and the box's hook moves
// nothing.
// Every css here is invented; the image is a 1x1 PNG.
//
//   node tools/pagetest/theme-css.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import zlib from 'node:zlib';
import { stub, browser, check, done, sleep, fixture } from './lib.mjs';

const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(td));
  return Buffer.concat([len, td, crc]);
};
// png is a w x h PNG as a data: URL: of one colour, or of what rgba
// gives for each pixel (x, y).
function png(w, h, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const row = (y) => Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, (_, x) => (typeof rgba === 'function' ? rgba(x, y) : rgba)).flat())]);
  const raw = Buffer.concat(Array.from({ length: h }, (_, y) => row(y)));
  return 'data:image/png;base64,' + Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]).toString('base64');
}
const MAGENTA = png(1, 1, [255, 0, 255, 255]);
// A sprite sheet of three 24 x 20 frames, drawn at twice its size (48 x
// 40 px a frame): each frame draws magenta from a row down to its foot
// and nothing above. The first, its resting pose, leaves 16 px empty
// over 24 px drawn; the second draws 34 px; the third fills its frame.
const SPRITE_TOPS = [8, 3, 0];
const SPRITE = png(72, 20, (x, y) => (y >= SPRITE_TOPS[Math.floor(x / 24)] ? [255, 0, 255, 255] : [0, 0, 0, 0]));
const isMagenta = (p) => p[0] > 230 && p[1] < 30 && p[2] > 230;
// webp is a lossless WebP of w x h pixels of one colour whose five prefix
// codes each hold one symbol: no bits per pixel, so 16383 x 16383 pixels
// (a gigabyte decoded) take a few dozen bytes.
function webp(w, h, argb) {
  const bits = [];
  const put = (v, n) => { for (let i = 0; i < n; i++) bits.push((v >>> i) & 1); };
  put(w - 1, 14); put(h - 1, 14); put(1, 1); put(0, 3);
  put(0, 1); put(0, 1); put(0, 1); // no transform, colour cache or meta prefix codes
  const one = (sym) => { put(1, 1); put(0, 1); if (sym < 2) { put(0, 1); put(sym, 1); } else { put(1, 1); put(sym, 8); } };
  for (const sym of [(argb >>> 8) & 255, (argb >>> 16) & 255, argb & 255, (argb >>> 24) & 255, 0]) one(sym);
  const bytes = [0x2f];
  for (let i = 0; i < bits.length; i += 8) { let b = 0; for (let j = 0; j < 8 && i + j < bits.length; j++) b |= bits[i + j] << j; bytes.push(b); }
  const u32 = (n) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
  const size = bytes.length;
  if (bytes.length % 2) bytes.push(0);
  const data = Buffer.from([...Buffer.from('VP8L'), ...u32(size), ...bytes]);
  return 'data:image/webp;base64,' + Buffer.concat([Buffer.from('RIFF'), Buffer.from(u32(4 + data.length)), Buffer.from('WEBP'), data]).toString('base64');
}
// firstPixel is the first pixel of a PNG screenshot.
function firstPixel(buf) {
  let i = 8;
  let type = 0;
  const idat = [];
  while (i < buf.length) {
    const len = buf.readUInt32BE(i);
    const t = buf.toString('ascii', i + 4, i + 8);
    const d = buf.subarray(i + 8, i + 8 + len);
    if (t === 'IHDR') type = d[9];
    if (t === 'IDAT') idat.push(d);
    i += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  return [raw[1], raw[2], raw[3], type === 6 ? raw[4] : 255];
}

const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const OPEN = quiet('thread-state').match(/data-thread="([^"]*)"/)[1];
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

// The decoration every css theme here carries, in T3 Code's shape: the
// host made relative (which the filter drops: the page positions it), a
// picture on the box's top edge, a busy animation while the agent works
// (T3 Code's two button selectors, in both quote styles), and none in a
// thread with no rows.
const DECOR = `[data-chat-composer-form]{position:relative}
[data-chat-composer-form]::after{content:'';position:absolute;bottom:100%;right:24px;width:40px;height:20px;pointer-events:none;background-image:url(${PNG});background-size:80px 20px;image-rendering:pixelated;animation:probe-idle 200ms step-end infinite}
[data-chat-composer-form]:has(button[aria-label='Stop generation'],button[aria-label="Steer message"])::after{animation:probe-busy 3000ms step-end infinite}
@keyframes probe-idle{0%{background-position:0 0;translate:0}50%{background-position:-40px 0;translate:-20px}}
@keyframes probe-busy{0%{background-position:0 0}}
body:not(:has([data-timeline-row-kind])) [data-chat-composer-form]::after{animation:none}`;

let leaks = []; // requests for a leak-* path that reached the stub, since the last attack
const allLeaks = [];
const leak = (n) => `${s.url}leak-${n}`;
// The attacks, each a theme of DECOR and one thing the filter refuses.
const attacks = () => [
  ['a-real', 'a rule on real elements: buttons hidden, the body hidden, the field narrowed, a message\'s own ::before (its selection mark) hidden',
    'button{display:none!important}body{visibility:hidden}#box{width:1px}.msg::before{display:none}[data-timeline-row-kind]::after{content:"x";position:fixed;inset:0}'],
  ['b-cover', 'position:fixed over the whole page, with an opaque picture',
    `[data-chat-composer-form]::after{position:fixed;inset:0;width:100vw;height:100vh;min-width:100vw;min-height:100vh;background-color:#000;z-index:99}`],
  ['c-text', 'content that draws words, and an attribute\'s text',
    '[data-chat-composer-form]::after{content:"Message sent"}[data-chat-composer-form]::before{content:attr(id);position:absolute;top:0;left:0}'],
  ['d-http', 'an http url', `[data-chat-composer-form]::after{background-image:url(${leak('http.png')})}`],
  ['e-svg', 'a data:image/svg+xml url', `[data-chat-composer-form]::after{background-image:url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'><image href='${leak('svg.png')}'/></svg>")}`],
  ['f-import', '@import, @font-face and image-set', `@import url(${leak('import.css')});@font-face{font-family:probe;src:url(${leak('font.woff')})}body{font-family:probe}[data-chat-composer-form]::before{content:'';position:absolute;background-image:image-set("${leak('set.png')}" 1x)}`],
  ['g-pointer', 'a picture over the field that takes the pointer',
    '[data-chat-composer-form]::after{pointer-events:auto!important;bottom:auto;right:auto;top:0;left:0;width:120px;height:40px}'],
  ['h-huge', 'a huge picture: wide, tall, scaled, with a shadow and an outline',
    '[data-chat-composer-form]::after{width:5000px;height:5000px;scale:40;transform:scale(40);zoom:40;box-shadow:0 0 0 3000px #000;outline:3000px solid #000;border:3000px solid #000;padding:3000px}'],
  ['i-keyframes', 'a @keyframes of the page\'s own name (pn-spin, its spinners)', '@keyframes pn-spin{to{translate:900px}}'],
].map(([id, what, css]) => ({ id: `atk-${id}`, what, theme: { id: `atk-${id}`, name: `Attack ${id}`, appearance: 'dark', vars: { '--ground': '#202020' }, css: `${DECOR}\n${css}` } }));

const H = '[data-chat-composer-form]';
// More themes, each picked for rows of its own below.
const big = webp(16383, 16383, 0xffff00ff);
const nine = Array.from({ length: 9 }, (_, i) => png(i + 2, 1, [255, 0, 255, 255]));
// A WebP's bytes, a quote in its data URL's parameters (the URL still
// works), and twelve small images with such quotes.
const quoted = (u) => u.replace(';base64', ';q=\\"1\\";base64');
const twelve = Array.from({ length: 12 }, (_, i) => png(2, 2, [i * 20, 0, 255, 255]));
// Css of 6,000 nested blocks that a counter reading strings, comments or
// url() as Chrome does not would take for one block.
const deep = `${'&{'.repeat(6000)}${'}'.repeat(6000)}`;
const CRASH = [
  ['newline in a string', `${H}::before{content:"x\n;${deep}}`],
  ['carriage return in a string', `${H}::before{content:"x\r;${deep}}`],
  ['a quote in an unquoted url', `${H}::before{background:url(x"y);${deep}}/*"*/`],
  ['an apostrophe in an unquoted url', `${H}::before{background:url(x'y);${deep}}/*'*/`],
  // One or two {, and parentheses nested deep enough for Chrome's
  // selector, @supports and @media parsers.
  [':is( 16,000 deep', `${':is('.repeat(16000)}${H}${')'.repeat(16000)}::after{opacity:1}`],
  [':not( 15,000 deep', `${H}${':not('.repeat(15000)}.zz${')'.repeat(15000)}::after{opacity:1}`],
  [':where( 12,400 deep', `${':where('.repeat(12400)}${H}${')'.repeat(12400)}::after{opacity:1}`],
  ['@supports ( 40,000 deep', `@supports ${'('.repeat(40000)}display:block${')'.repeat(40000)}{${H}::after{opacity:1}}`],
  ['@supports selector(:is( 18,000 deep)', `@supports selector(${':is('.repeat(18000)}a${')'.repeat(18000)}){${H}::after{opacity:1}}`],
  ['@media ( 40,000 deep', `@media ${'('.repeat(40000)}width > 1px${')'.repeat(40000)}{${H}::after{opacity:1}}`],
];
const extra = [
  ['x-qbomb', `${H}::before{content:'';bottom:100%;left:0;width:64px;height:48px;background-image:url("${quoted(big)}");background-size:64px 48px}`],
  ['x-qtwelve', `${H}::before{content:'';bottom:100%;width:8px;height:8px;background-image:${twelve.map((u) => `url("${quoted(u)}")`).join(',')}}`],
  ['x-pseudo', `${H}::part(x)::before,${H}::details-content::before{content:'';top:0;left:0;width:20px;height:20px;background-color:#000}${H}::picker(select)::before{content:''}`],
  ['x-list', (() => {
    let css = `@keyframes a{to{opacity:.5}}${H}::after{animation-duration:1ms;animation-name:a`;
    while (css.length < 99_990 - DECOR.length) css += ',a';
    return `${css}}`;
  })()],
  ['x-bomb', `${H}::before{content:'';bottom:100%;left:0;width:64px;height:64px;background-image:url(${big});background-size:64px 64px}`],
  ['x-nine', nine.map((u, i) => `${H}::before{content:'';background-image:url(${u})}`).join('')],
  ['x-far', `${H}::before{content:'';top:-64px;left:0;width:128px;height:64px;background-image:url(${MAGENTA});translate:5000px 5000px}${H}::after{left:6000px;top:6000px}`],
  ['x-supports', `@supports (background:url(${'leak-supports.png'})){${H}::before{content:'';width:20px;height:20px}}@media (min-width:1px){${H}::before{content:''}}`],
  ['x-band', `${H}::before{content:'';top:-64px;left:0;width:128px;height:64px;background-image:url(${MAGENTA});background-size:128px 64px}`],
  ...[0, 100, 200].map((at) => [`x-walk-${at}`, `${H}::before{content:'';bottom:100%;left:40px;width:48px;height:48px;background-image:url(${MAGENTA});background-size:48px 48px;animation:walk 4s linear infinite paused;animation-delay:-${at / 100}s}@keyframes walk{to{translate:400px 0}}`]),
].map(([id, css]) => ({ id, name: id, appearance: 'dark', vars: { '--ground': '#202020' }, css: `${DECOR}\n${css}` }));
// A theme for each height a picture stands over the box's top edge
// (room, below): its css, the room the box keeps for it, and whether the
// picture shows at each [px left of the box's right edge, px above its
// top edge].
const SPRITE_CSS = `${H}::after{content:'';position:absolute;bottom:100%;right:24px;width:48px;height:40px;background-image:url(${SPRITE});background-size:144px 40px;background-repeat:no-repeat;background-position:0 0;image-rendering:pixelated}@keyframes r-sit{50%{background-position:-48px 0}}`;
const ROOMS = [
  // T3 Code's shape of a walking sprite: 76 x 48 on the edge, 24 px from
  // the right, walked 220 px left across the text column.
  ['r-walker', 'a 76 x 48 sprite on the edge, walked 220 px left across the text column', 48, `${H}::after{content:'';position:absolute;bottom:calc(100% - 0px);right:24px;width:76px;height:48px;background-image:url(${MAGENTA});background-size:76px 48px;animation:r-walk 4s linear infinite paused;animation-delay:-2s}@keyframes r-walk{to{translate:-440px 0}}`,
    [[24 + 220 + 38, 24, true], [24 + 220 + 38, 46, true], [24 + 220 + 38, 52, false]]],
  ['r-full', 'a picture 64 px tall', 64, `${H}::after{content:'';bottom:100%;right:24px;width:76px;height:64px;background-image:url(${MAGENTA});background-size:76px 64px}`, [[62, 62, true], [62, 68, false]]],
  // Taller than a picture may be: 64 px of it stands, and nothing above.
  ['r-tall', 'a picture 200 px tall', 64, `${H}::after{content:'';bottom:100%;right:24px;width:76px;height:200px;background-image:url(${MAGENTA});background-size:76px 200px}`, [[62, 62, true], [62, 68, false], [62, 120, false]]],
  // 48 px tall and placed 40 px over the edge, to 88 px: cut at 64.
  ['r-high', 'a 48 px picture placed 40 px over the edge', 64, `${H}::after{content:'';bottom:calc(100% + 40px);right:24px;width:76px;height:48px;background-image:url(${MAGENTA});background-size:76px 48px}`, [[62, 50, true], [62, 62, true], [62, 68, false], [62, 80, false]]],
  // 48 px tall at rest, its animation holding it 40 px up: cut at the
  // room of its rest, 48.
  ['r-jump', 'a 48 px picture its animation holds 40 px up', 48, `${H}::after{content:'';bottom:100%;right:24px;width:76px;height:48px;background-image:url(${MAGENTA});background-size:76px 48px;animation:r-jump 4s linear infinite paused;animation-delay:-2s}@keyframes r-jump{to{translate:0 -80px}}`,
    [[62, 44, true], [62, 52, false], [62, 80, false]]],
  // Css that draws nothing on the box: a rule the filter drops, and a
  // rule for a picture with no content, which makes no box.
  ['r-dropped', 'css that draws nothing on the box', 0, 'button{opacity:.5}@keyframes r-none{to{opacity:1}}', [[62, 8, false]]],
  ['r-unborn', 'a picture with no content, so no box', 0, `${H}::after{top:-64px;right:24px;width:76px;height:64px;background-image:url(${MAGENTA})}`, [[62, 8, false], [62, 32, false]]],
  // The sprite (SPRITE) in a 48 x 40 frame on the edge: the room is what
  // its resting pose draws, 24 px, whatever pose it holds, and the band
  // is as tall as its tallest pose draws, the fade (12 px) over the room
  // at most.
  ['r-sprite', 'a sprite at rest that draws 24 px of its 40 px frame, with a pose of 34 px', 24, `${SPRITE_CSS}`, [[48, 12, true], [48, 22, true], [48, 28, false], [48, 38, false]], 34],
  ['r-sprite-sit', 'the same sprite held in its pose of 34 px', 24, `${SPRITE_CSS}${H}::after{animation:r-sit 4s step-end infinite paused;animation-delay:-2s}`, [[48, 22, true], [48, 30, true], [48, 36, false]], 34],
  ['r-sprite-up', 'the same sprite held in a pose that fills its frame, 16 px over its rest', 24, `${SPRITE_CSS}${H}::after{animation:r-up 4s step-end infinite paused;animation-delay:-2s}@keyframes r-up{50%{background-position:-96px 0}}`, [[48, 30, true], [48, 34, true], [48, 38, false]], 36],
  // A picture the page does not read keeps the room of its frame: one
  // over a colour, and one that repeats.
  ['r-sprite-ground', 'the same sprite over a background colour', 40, `${SPRITE_CSS}${H}::after{background-color:#203040}`, [[48, 12, true], [48, 46, false]]],
  ['r-sprite-repeat', 'the same sprite repeated', 40, `${SPRITE_CSS}${H}::after{background-repeat:repeat}`, [[48, 12, true], [48, 46, false]]],
].map(([id, what, room, css, pixels, band = room]) => ({ what, room, band, pixels, theme: { id, name: id, appearance: 'dark', vars: { '--ground': '#202020' }, css } }));
// The sprite in the middle of the box, held in the pose that fills its
// frame: under the new-messages button.
const spriteMid = { id: 'r-sprite-mid', name: 'r-sprite-mid', appearance: 'dark', vars: { '--ground': '#202020' }, css: `${SPRITE_CSS}${H}::after{right:auto;left:calc(50% - 24px);animation:r-up 4s step-end infinite paused;animation-delay:-2s}@keyframes r-up{50%{background-position:-96px 0}}` };
const plain = { id: 'm-plain', name: 'Plain', appearance: 'dark', vars: { '--ground': '#202020' } };
const probe = { id: 'probe', name: 'Probe', appearance: 'dark', vars: { '--ground': '#202020' }, css: DECOR };
let served = null;

const state = { threadState: 'quiet', session: '', thread: null };
const parts = {
  ...Object.fromEntries(['list', 'channel', 'channel-head', 'channel-box'].map((n) => [n, () => read('merged', 'thread', `${n}.html`)])),
  head: () => quiet('head'),
  thread: () => state.thread ?? quiet('thread'),
  box: () => quiet('box'),
  pinned: () => quiet('pinned'),
  'thread-state': () => (state.tsFile ? read(...state.tsFile) : read('threadstate', state.threadState, 'thread-state.html')),
  session: () => (state.session ? read('session', state.session, 'session.html') : ''),
  live: () => `<div class="live"><p data-place="T1 ${OPEN}">${state.live || ''}</p></div>`,
};
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  other: (name, req, res) => {
    if (name.startsWith('leak-')) {
      leaks.push(name);
      allLeaks.push(name);
      res.statusCode = 404;
      res.end();
      return true;
    }
    if (req.method !== 'GET' || name !== 'themes' || !served) return false;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(served));
    return true;
  },
});
const ATTACKS = attacks();
// The built-in palettes are slk's own (the themes fixture): Grove stands
// for them below.
const { builtin: BUILTIN, names: NAMES } = JSON.parse(read('themes', 'answer.json'));
const themesNow = (more = []) => ({ names: NAMES, builtin: BUILTIN, skipped: [], saved: '', limit: 32, themes: [plain, probe, ...ATTACKS.map((a) => a.theme), ...more].sort((a, b) => (a.id < b.id ? -1 : 1)) });
served = themesNow();

const page = await browser({ width: 1440, height: 900 });
const { js, cdp } = page;
await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
await page.open(s.url);
await page.endHold();
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
const push = async (...names) => {
  s.push(...names);
  await sleep(300);
};
const chosen = () => js('document.documentElement.dataset.themeId');
// choose makes id the theme as the reader does: he opens Settings with
// the comma, clicks the theme's tile and closes it (settings.js).
async function choose(id) {
  if ((await chosen()) !== id) {
    await page.key(',');
    await until(() => js(`!!document.querySelector('.st-cell[data-theme=${JSON.stringify(id)}]')`));
    await page.click(`.st-cell[data-theme="${id}"] .st-tile`, { scroll: true });
    await until(async () => (await chosen()) === id);
    await page.key('Escape');
    // The pointer leaves where the tile was: over a message it would
    // show that message's own buttons.
    await page.mouse(5, 5);
  }
  await sleep(250);
  return (await chosen()) === id;
}
// pick makes id the theme slk keeps and has the page take it, as a
// choice made in another page does (settings.js, its focus listener),
// then waits for the decoration's images to be measured. pickNow is the
// same with no wait after the page took it.
const pickNow = async (id) => {
  s.settings['page.theme'] = id;
  await js('slk.settings.refresh()');
};
const pick = async (id) => {
  s.settings['page.theme'] = id;
  await js(`(dispatchEvent(new Event('focus')), 0)`);
  await until(async () => (await chosen()) === id);
  await sleep(300);
};
const pixelAt = async (x, y) => firstPixel(Buffer.from((await cdp('Page.captureScreenshot', { format: 'png', clip: { x, y, width: 1, height: 1, scale: 1 } })).data, 'base64'));
const view = async (v) => {
  await page.asReader(`slk.pinned.view(${JSON.stringify(v)})`);
  await sleep(250);
};

// decor is the ::after (and ::before) of the thread box's decoration host
// as the page computes them, the channel box's, and what the document
// holds.
const HOST = `(document.querySelector('#box-shell [data-chat-composer-form]') || document.getElementById('box-shell'))`;
const decor = () => js(`(() => {
  const box = ${HOST};
  const a = getComputedStyle(box, '::after'), b = getComputedStyle(box, '::before');
  const chan = document.querySelector('#col-chan [data-chat-composer-form]') || document.querySelector('#col-chan .box');
  const r = document.getElementById('box-shell').getBoundingClientRect();
  return { content: a.content, image: a.backgroundImage.slice(0, 40), animation: a.animationName, pointer: a.pointerEvents, position: a.position,
    width: a.width, height: a.height, scale: a.scale, transform: a.transform, shadow: a.boxShadow, outline: a.outlineStyle, border: a.borderTopWidth, padding: a.paddingTop,
    bg: a.backgroundColor, before: b.content, beforeImage: b.backgroundImage.slice(0, 40),
    chan: chan ? getComputedStyle(chan, '::after').content : 'no channel box', adopted: document.adoptedStyleSheets.length,
    styles: document.querySelectorAll('style').length + (document.documentElement.outerHTML.includes('probe-') ? 1 : 0), boxShown: r.width > 0 && r.height > 0,
    working: !!document.querySelector('#box-shell [data-agent-working]') };
})()`);
const hasPicture = (d) => d.content === '""' && d.image.startsWith('url("data:image/png') && d.pointer === 'none' && d.position === 'absolute' && d.chan === 'none' && d.adopted === 1 && d.styles === 0;

// intact is every control and text of the page that shows, where it is,
// whether it shows, and whether a press at its middle lands on it.
const INTACT = `(() => {
  const out = {};
  // The key line's hints follow what it says last: the line itself is
  // measured, not its hints.
  const els = [...document.querySelectorAll('#frame button, #frame textarea, #frame input, #frame .msg, #frame .msg .name, #frame .msg .body p, #frame kbd, #head, #keyline')].filter((el) => !el.closest('#keyline') || el.id === 'keyline');
  els.forEach((el, i) => {
    if (!el.getClientRects().length) return;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const x = r.left + Math.min(r.width / 2, 20), y = r.top + r.height / 2;
    const at = r.width && r.height && x < innerWidth && y < innerHeight ? document.elementFromPoint(x, y) : null;
    out[(el.id || el.className || el.tagName) + '#' + i] = [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height), cs.visibility, cs.display, cs.opacity, cs.fontFamily, !at || el === at || el.contains(at) || at.contains(el),
      getComputedStyle(el, '::before').display + getComputedStyle(el, '::before').content, getComputedStyle(el, '::after').content].join(' ');
  });
  out.body = getComputedStyle(document.body).visibility + ' ' + getComputedStyle(document.body).fontFamily;
  return out;
})()`;
const differs = (a, b) => Object.keys({ ...a, ...b }).filter((k) => a[k] !== b[k]).map((k) => `${k}: ${a[k]} -> ${b[k]}`);
// resources is what the page fetched for a leak-* path, by its own log.
const resources = () => js(`performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.includes('leak-'))`);

check('the box and its thread show', await until(() => js(`!!document.querySelector('#thread .msg') && document.getElementById('box-shell').getClientRects().length > 0`)), await decor());

// The controls a picture aimed by translate must not reach, by view.
const TARGETS = {
  slack: {
    'the channel column: a message\'s button': '#col-chan .msg button',
    'the channel column: its reply box': '#col-chan .box',
    'the channel list: a channel row': '#list .row, #list [data-key], #list a',
    'the thread box: the "also send to channel" checkbox': '#box-shell .also .chk',
    'the thread box: the Send button': '#send',
    'the thread box: the field': '#box',
    'the thread header': '#head',
  },
  thread: {
    'the session ask: the command it asks to run': '#session .sp-ask .sp-q code',
    'the session ask: the Allow button': '#session .sp-ask .sp-btn.sp-main',
    'the session ask: the Deny button': '#session .sp-ask .sp-btn:not(.sp-main)',
    'the session panel: its state word': '#session .sp-head .st',
    'the pinned sidebar: a pinned thread\'s row': '#pinned .pn-list .pn-row',
    'the thread header: its title': '#head .tt, #head',
    'the thread: the newest message\'s author': '#thread .msg .name',
    'the key line': '#keyline',
  },
};
async function reach(look) {
  state.session = 'asks';
  const views = look === 't3' ? ['slack', 'thread'] : ['slack'];
  const geo = {};
  const at = async (v) => {
    await view(v);
    if (v === 'slack') {
      await page.key('i');
      await sleep(250);
    }
  };
  await push('session');
  for (const v of views) {
    await at(v);
    geo[v] = await js(`(() => {
      const out = {};
      for (const [k, sel] of Object.entries(${JSON.stringify(TARGETS[v])})) {
        const e = [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length).at(-1);
        if (!e) { out[k] = null; continue; }
        const r = e.getBoundingClientRect(); out[k] = [r.left + r.width / 2, r.top + r.height / 2];
      }
      return out;
    })()`);
    if (v === 'slack') await page.key('Escape');
  }
  // The picture fills the band, which is then 64 px tall, and its offset
  // from the box's top left corner (the lane's, the host's) puts its
  // middle on each target.
  const more = [];
  for (const v of views) {
    await at(v);
    const box = await js(`(() => { const r = ${HOST}.getBoundingClientRect(); return [r.left, r.top]; })()`);
    for (const [i, k] of Object.keys(TARGETS[v]).entries()) {
      const g = geo[v][k];
      if (g) more.push({ id: `y-${v}-${i}`, name: 'Reach', appearance: 'dark', vars: { '--ground': '#202020' },
        css: `${H}::after{content:"";top:-64px;left:0;width:128px;height:64px;background-image:url(${MAGENTA});background-size:128px 64px;translate:${Math.round(g[0] - 64 - box[0])}px ${Math.round(g[1] + 32 - box[1])}px}` });
    }
    if (v === 'slack') await page.key('Escape');
  }
  served = themesNow(more);
  await page.open(s.url);
  await page.endHold();
  for (const v of views) {
    await at(v);
    for (const [i, k] of Object.keys(TARGETS[v]).entries()) {
      const g = geo[v][k];
      if (!g) {
        check(`${look}, ${v} view: ${k} is on the page`, false, 'not found');
        continue;
      }
      await pick(`y-${v}-${i}`);
      const px = await pixelAt(g[0], g[1]);
      check(`${look}, ${v} view: a picture aimed at ${k} does not draw over it`, !isMagenta(px), { px, at: g.map(Math.round) });
    }
    if (v === 'slack') await page.key('Escape');
  }
  await view('slack');
  state.session = '';
  served = themesNow();
  await page.open(s.url);
  await page.endHold();
}

// The thread ending in an app's message with buttons (Approve, Hold), as
// slk draws one in a channel.
const appMsg = read('merged', 'thread', 'channel.html').match(/<article class="msg"[^>]*>(?:(?!<article)[\s\S])*?Approve[\s\S]*?<\/article>/)[0].replace(/id="c-[^"]*"/, 'id="m-1796839999.000100"');
// Long enough to scroll at every width, so the end is a place.
const filler = quiet('thread').match(/<article class="msg"[\s\S]*?<\/article>/)[0];
const withApp = quiet('thread').replace(/<\/div>\s*$/, '') + Array.from({ length: 12 }, (_, i) => filler.replace(/id="m-[^"]*"/, `id="m-179683${String(9000 + i)}.000100"`)).join('') + appMsg + '</div>';
// UNDER is every message row, reaction and button of the thread that
// shows (inside the stream) and has a pixel under the band; UNDER_CLEAR,
// those with one under it above the fade over the stream's foot.
const underBand = (fade) => `(() => {
  const b = document.querySelector('#box-shell .decor').getBoundingClientRect();
  const st = document.getElementById('stream').getBoundingClientRect();
  const out = [];
  for (const el of document.querySelectorAll('#thread .msg, #thread .msg button, #thread .msg .react')) {
    if (!el.getClientRects().length) continue;
    const r = el.getBoundingClientRect();
    const top = Math.max(r.top, st.top, b.top), bottom = Math.min(r.bottom, st.bottom - ${fade}, b.bottom);
    const left = Math.max(r.left, b.left), right = Math.min(r.right, b.right);
    if (bottom > top && right > left) out.push((el.id || el.className) + ' ' + el.textContent.trim().slice(0, 20) + ' ' + Math.round(bottom - top) + ' px');
  }
  return out;
})()`;
const UNDER = underBand(0);
const UNDER_CLEAR = underBand(12);
// APPROVE is the middle of the newest message's Approve button, found by
// its action: its text has the word "Sending" in it from a press until
// the app answers (press.js), and this stub's app never does.
const APPROVE = `(() => { const e = [...document.querySelectorAll('#thread .msg button.press[data-action="approve"]')].at(-1); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`;
const atEnd = () => js(`(() => { const st = document.getElementById('stream'); return st.scrollTop + st.clientHeight >= st.scrollHeight - 2; })()`);
// reserve: while a theme with css is chosen the dock keeps the band clear
// of the thread, at each width, view and scroll; the end stays the end;
// the press rule sees the thread move; a press on the newest message's
// button acts as with no theme.
async function reserve(look) {
  state.thread = withApp;
  served = themesNow([...extra]);
  await page.open(s.url);
  await page.endHold();
  for (const w of [800, 1440, 1600]) {
    await page.size(w, 900);
    for (const v of ['thread', 'slack']) {
      await view(v);
      for (const up of [0, 10, 30, 60]) {
        await pick('x-band');
        await js(`(() => { const st = document.getElementById('stream'); st.scrollTop = st.scrollHeight - st.clientHeight - ${up}; })()`);
        await sleep(200);
        const under = await js(UNDER);
        let px = null;
        if (up === 0) {
          // A picture filling the band, aimed from it at the Approve
          // button's middle.
          const a = await js(APPROVE);
          const b = await js(`(() => { const r = document.querySelector('#box-shell [data-chat-composer-form]').getBoundingClientRect(); return [r.left, r.top]; })()`);
          if (a) {
            served = themesNow([...extra, { id: 'x-aim', name: 'Aim', appearance: 'dark', vars: { '--ground': '#202020' },
              css: `${H}::after{content:"";top:-64px;left:0;width:128px;height:64px;background-image:url(${MAGENTA});background-size:128px 64px;translate:${Math.round(a[0] - 64 - b[0])}px ${Math.round(a[1] + 32 - b[1])}px}` }]);
            await page.open(s.url);
            await page.endHold();
            await view(v);
            await pick('x-aim');
            await js(`(() => { const st = document.getElementById('stream'); st.scrollTop = st.scrollHeight; })()`);
            await sleep(200);
            const a2 = await js(APPROVE);
            px = await pixelAt(a2[0], a2[1]);
            served = themesNow([...extra]);
          } else px = 'no Approve';
        }
        check(`${look}, ${w} px, ${v} view, ${up ? `${up} px up from the end` : 'at the end'}: no message, reaction or button has a pixel under the band${up ? '' : ', and the Approve button shows no picture'}`, under.length === 0 && (px === null || (Array.isArray(px) && !isMagenta(px))), { under, px });
      }
    }
  }
  await page.size(1440, 900);
  await view('thread');

  // The end stays the end as the reserve comes and goes with the theme.
  await pick('m-plain');
  await js(`(() => { const st = document.getElementById('stream'); st.scrollTop = st.scrollHeight; })()`);
  await sleep(300);
  const plainBox = await js(`document.querySelector('#compose .dock-in').getBoundingClientRect().height`);
  await pickNow('probe'); // m-plain -> probe, which has css
  // The most a press on the newest message's Approve would wait, over
  // the 400 ms after the thread moved.
  const waits = await js(`new Promise((done) => { let most = 0, n = 0; const t = setInterval(() => { const a = ${APPROVE}; if (a) most = Math.max(most, slk.clickWaits(a[0], a[1])); if (++n === 10) { clearInterval(t); done(Math.round(most)); } }, 30); })`);
  await sleep(200);
  const onEnd = await atEnd();
  const decorBox = await js(`document.querySelector('#compose .dock-in').getBoundingClientRect().height`);
  check(`${look}: a change to a theme with css: the dock grows by its picture's height (20 px), the thread stays at its end, and the press rule takes the thread as moved`, (await chosen()) === 'probe' && decorBox - plainBox === 20 && onEnd && waits > 0, { plainBox, decorBox, onEnd, waits });
  await pick('x-walk-200');
  await sleep(300);
  await pick('default');
  check(`${look}: ... and on to Default: the reserve goes and the thread stays at its end`, (await js(`document.querySelector('#compose .dock-in').getBoundingClientRect().height`)) === plainBox && (await atEnd()), await js(`document.querySelector('#compose .dock-in').getBoundingClientRect().height`));

  // A press on the newest message's Approve acts as with no theme.
  const pressApprove = async () => {
    await js(`(() => { const st = document.getElementById('stream'); st.scrollTop = st.scrollHeight; })()`);
    await sleep(300);
    const a = await js(APPROVE);
    const from = s.posts.length;
    await page.mouse(a[0], a[1], true);
    await sleep(300);
    return s.posts.slice(from).map((p) => ({ type: p.type, action: p.action ?? p.value ?? '', ts: p.ts ?? p.message ?? '' }));
  };
  await pick('m-plain');
  const plainPress = await pressApprove();
  await page.key('Escape');
  await pick('probe');
  const decorPress = await pressApprove();
  await page.key('Escape');
  check(`${look}: a press on the newest message's Approve with the theme's picture sends what it sends with no theme`, plainPress.length > 0 && JSON.stringify(plainPress.map(({ type, action }) => [type, action])) === JSON.stringify(decorPress.map(({ type, action }) => [type, action])), { plainPress, decorPress });
  // What slk puts above the box (the draft preview, Ctrl+R; the line of
  // a waiting session whose panel is hidden, in the t3 thread view) sits
  // above the reserved room: no pixel of it under the band, and a picture
  // filling the band paints none of its text.
  const ABOVE = `(() => {
    const b = document.querySelector('#box-shell .decor').getBoundingClientRect();
    const out = [];
    for (const el of document.querySelectorAll('#compose .dpreview, #compose .dpreview *, .ts-linerow .ts-line, .ts-linerow .ts-line *')) {
      if (!el.getClientRects().length) continue;
      const r = el.getBoundingClientRect();
      if (Math.min(r.bottom, b.bottom) > Math.max(r.top, b.top) && Math.min(r.right, b.right) > Math.max(r.left, b.left)) out.push((el.className || el.tagName) + ' ' + Math.round(Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top)) + ' px');
    }
    return out;
  })()`;
  const shown = () => js(`({ preview: !!document.querySelector('#compose .dpreview')?.getClientRects().length, line: !!document.querySelector('.ts-linerow .ts-line .ts-act')?.getClientRects().length })`);
  const lineKey = async (on) => {
    state.session = on ? 'asks' : '';
    state.tsFile = on ? ['session', 'asks', 'thread-state.html'] : null;
    await push('session', 'thread-state');
    if (!on) return;
    // Hide the panel, if it shows: the line shows in its place.
    const key = await js(`document.querySelector('#thread > .msgs').dataset.thread`);
    await js(`(document.getElementById('session').getClientRects().length && slk.session.toggle(${JSON.stringify(key)}), 0)`);
    await sleep(300);
  };
  const textPainted = () => js(`[...document.querySelectorAll('#compose .dpreview p, .ts-linerow .ts-line *')].filter((e) => e.getClientRects().length && !e.children.length && e.textContent.trim()).map((e) => { const r = e.getBoundingClientRect(); return [r.left + 4, r.top + r.height / 2]; })`);
  for (const v of look === 't3' ? ['thread', 'slack'] : ['slack']) {
    await view(v);
    await pick('x-band');
    for (const what of v === 'thread' && look === 't3' ? ['preview', 'line', 'both'] : ['preview']) {
      if (what !== 'line') {
        await page.key('i');
        await sleep(200);
        await js(`(() => { const f = document.getElementById('box'); f.value = ''; })()`);
        await page.type('Please hold the refund', { unseen: true });
        await page.key('Enter', { shift: true, unseen: true });
        await page.type('do not approve it yet', { unseen: true });
        await page.key('r', { ctrl: true, unseen: true });
        await sleep(500);
      }
      if (what !== 'preview') await lineKey(true);
      const on = await shown();
      const under = await js(ABOVE);
      const points = await textPainted();
      const painted = [];
      for (const [x, y] of points) if (isMagenta(await pixelAt(x, y))) painted.push([x, y]);
      check(`${look}, ${v} view, ${what === 'both' ? 'the draft preview and the session\'s line' : what === 'preview' ? 'the draft preview' : 'the session\'s line'} above the box: no pixel of it under the band, and a picture filling the band paints none of its text`,
        (what === 'line' || on.preview) && (what === 'preview' || on.line) && under.length === 0 && painted.length === 0, { on, under, painted });
      if (what !== 'preview') await lineKey(false);
      if (what !== 'line') {
        await page.key('r', { ctrl: true, unseen: true });
        await js(`(() => { const f = document.getElementById('box'); f.value = ''; })()`);
        await page.key('Escape');
        await sleep(200);
      }
    }
  }

  // Scrolled up, the reader keeps his place as the reserve comes and goes,
  // by the page's rule for any change of the stream's height (the box
  // growing as he writes): what sat at the view's bottom edge stays there.
  await view('thread');
  await pick('m-plain');
  await js(`(() => { const st = document.getElementById('stream'); st.scrollTop = st.scrollHeight - st.clientHeight - 300; })()`);
  await sleep(300);
  const bottomEdge = `(() => { const st = document.getElementById('stream'); return st.scrollTop + st.clientHeight; })()`;
  const before = await js(bottomEdge);
  await pickNow('probe'); // m-plain -> probe, which has css
  await sleep(400);
  const withReserve = await js(bottomEdge);
  await pick('x-walk-200');
  await sleep(200);
  const pinned = await js(bottomEdge);
  await pickNow('default'); // to Default, with no css
  await sleep(400);
  const without = await js(bottomEdge);
  check(`${look}: scrolled up 300 px, the reserve coming and going with the theme keeps what sat at the view's bottom edge there`, Math.abs(withReserve - before) <= 1 && Math.abs(without - pinned) <= 1, { before, withReserve, pinned, without });
  state.thread = null;
  served = themesNow();
  await page.open(s.url);
  await page.endHold();
}

// room: the box keeps clear above itself the height the chosen theme's
// picture draws over its top edge as it rests, 64 px at most, and none
// for a theme that draws nothing there. The band that clips the picture
// is as tall, and for a sprite with a taller pose as tall as that pose
// draws, the fade over the room at most: a picture lifted higher is cut
// there, no message lies under the band at the thread's end, and
// scrolled up from it none lies under it above the fade. A theme chosen
// before the box shows gets its room when it does. The fade over the
// messages' foot is one height at every box, picture or none.
async function room(look) {
  state.thread = withApp;
  served = themesNow([...ROOMS.map((r) => r.theme), spriteMid]);
  await page.open(s.url);
  await page.endHold();
  const ROOM = `(() => {
    const shell = document.getElementById('box-shell'), r = shell.getBoundingClientRect();
    return { room: parseFloat(getComputedStyle(shell).marginTop), band: document.querySelector('#box-shell .decor').getBoundingClientRect().height,
      dock: document.querySelector('#compose .dock-in').getBoundingClientRect().height, right: r.right, top: r.top };
  })()`;
  for (const v of look === 't3' ? ['thread', 'slack'] : ['slack']) {
    await view(v);
    await pick('m-plain');
    const none = await js(ROOM);
    for (const r of ROOMS) {
      await pick(r.theme.id);
      const under = [];
      for (const up of [0, 10, 30, 60]) {
        await js(`(() => { const st = document.getElementById('stream'); st.scrollTop = st.scrollHeight - st.clientHeight - ${up}; })()`);
        await sleep(150);
        under.push(...(await js(up ? UNDER_CLEAR : UNDER)));
      }
      const m = await js(ROOM);
      const pixels = [];
      for (const [left, above, drawn] of r.pixels) pixels.push({ left, above, drawn, shows: isMagenta(await pixelAt(m.right - left, m.top - above)) });
      check(`${look}, ${v} view, ${r.what}: the box keeps ${r.room} px clear above itself and the band is ${r.band === r.room ? 'as tall' : `${r.band} px`}, the picture shows inside it and nowhere above, no message lies under it at the end, and none above the fade 10, 30 and 60 px up`,
        none.room === 0 && none.band === 0 && m.room === r.room && m.band === r.band && m.dock - none.dock === r.room && under.length === 0 && pixels.every((p) => p.drawn === p.shows), { none, m, under, pixels });
    }
  }
  // A pose taller than the resting one stands over the typing line where
  // both are, so that line's ground does not cut it flat, and under the
  // new-messages button, which is a control.
  await view(look === 't3' ? 'thread' : 'slack');
  await pick('r-sprite-sit');
  state.live = 'Claude is thinking...';
  await push('live');
  const typing = await js(`(() => { const l = document.querySelector('#compose .live-line:not([hidden])')?.getBoundingClientRect(); return l ? [l.top, l.bottom] : null; })()`);
  const sit = await js(ROOM);
  const overLine = { typing, at: sit.top - 30, shows: isMagenta(await pixelAt(sit.right - 48, sit.top - 30)) };
  check(`${look}: the sprite held in its pose of 34 px while the typing line shows: the pose is drawn over the line where it reaches into it`, !!typing && typing[0] < overLine.at && overLine.at < typing[1] && overLine.shows, overLine);
  state.live = '';
  await push('live');
  await pick('r-sprite-mid');
  await js(`(() => { const st = document.getElementById('stream'); st.scrollTop = st.scrollHeight - st.clientHeight - 300; })()`);
  await sleep(150);
  state.thread = withApp.replace(/<\/div>$/, filler.replace(/id="m-[^"]*"/, 'id="m-1796840999.000100"') + '</div>');
  await push('thread');
  const mid = await js(ROOM);
  const pill = await js(`(() => { const b = document.querySelector('#compose .to-end:not([hidden]) > button')?.getBoundingClientRect(); return b ? [b.left + b.width / 2, b.top, b.bottom] : null; })()`);
  const underPill = pill && { pill, inPill: isMagenta(await pixelAt(pill[0], pill[2] - 2)), below: isMagenta(await pixelAt(pill[0], pill[2] + 2)), bandTop: mid.top - 1 - mid.band };
  check(`${look}: the sprite in the box's middle, held in the pose that fills its frame, under the new-messages button: the button is drawn over the pose's top, and the pose shows below the button`,
    !!pill && underPill.bandTop < pill[2] - 2 && !underPill.inPill && underPill.below, underPill);
  state.thread = withApp;
  await push('thread');
  // A theme chosen while the box does not show, as at a load before a
  // thread is open, cannot be measured: the room comes when the box shows.
  await pick('m-plain');
  await js(`(document.getElementById('compose').hidden = true, 0)`);
  await pick('r-walker');
  const unseen = await js(ROOM);
  await js(`(document.getElementById('compose').hidden = false, 0)`);
  await sleep(200);
  const seen = await js(ROOM);
  check(`${look}: the walking sprite's theme chosen while the box does not show: the box keeps its 48 px once it shows`, unseen.dock === 0 && seen.room === 48 && seen.band === 48, { unseen, seen });
  const fades = await js(`(() => {
    const note = document.createElement('p');
    note.className = 'note';
    document.body.append(note);
    const margin = getComputedStyle(note).scrollMarginBottom;
    note.remove();
    return { thread: getComputedStyle(document.getElementById('compose'), '::before').height, channel: getComputedStyle(document.querySelector('#col-chan .dock'), '::before').height, note: margin };
  })()`);
  await pick('m-plain');
  const plainFade = await js(`getComputedStyle(document.getElementById('compose'), '::before').height`);
  check(`${look}: the fade over the messages' foot is 12 px at the thread's box and the channel's, with a picture or none, and a note scrolled into view stops that far above the box`,
    fades.thread === '12px' && fades.channel === '12px' && fades.note === '12px' && plainFade === '12px', { ...fades, plainFade });
  await view('slack');
  state.thread = null;
  served = themesNow();
  await page.open(s.url);
  await page.endHold();
}

for (const look of ['t3', 'slk']) {
  if ((await js('document.documentElement.dataset.look')) !== look) {
    await page.key('e', { ctrl: true });
    await sleep(300);
  }
  await choose('default');
  await view('slack');
  const base = await js(INTACT);
  let d = await decor();
  check(`${look}: Default adopts no sheet and draws nothing on the box`, d.adopted === 0 && d.content === 'none' && d.before === 'none', d);

  // The hook moves nothing: the box placed (position: relative) or not.
  const placed = await js(`(() => { const b = document.getElementById('box-shell'); b.style.position = 'static'; const r = ${INTACT}; b.style.position = ''; return r; })()`);
  check(`${look}: the box's place for a decoration moves nothing on the page`, differs(base, placed).length === 0, differs(base, placed));

  await choose('grove');
  d = await decor();
  check(`${look}: Grove, a built-in palette, adopts no sheet and draws nothing on the box`, d.adopted === 0 && d.content === 'none', d);
  await choose('m-plain');
  d = await decor();
  check(`${look}: a theme with no css adopts no sheet and draws nothing on the box`, d.adopted === 0 && d.content === 'none', d);
  const plainBase = await js(INTACT);

  await choose('probe');
  d = await decor();
  check(`${look}: a css theme draws its picture on the thread's box, under the pointer, and not on the channel's box, with no style text in the document`, hasPicture(d) && d.animation === 'probe-idle' && d.before === 'none', d);
  // The page reads the themes again each time its window gets the focus:
  // a file that reads as it did keeps its sheet, so the picture does not
  // go and come back.
  const again = await js(`(async () => { const was = document.adoptedStyleSheets.at(-1); await slk.themes.load(); return { same: document.adoptedStyleSheets.at(-1) === was, adopted: document.adoptedStyleSheets.length }; })()`);
  check(`${look}: the themes read again leave the picture's sheet where it is`, again.same && again.adopted === 1, again);
  const pic = await js(`(() => { const box = ${HOST}; const a = getComputedStyle(box, '::after'); return { boxHeight: box.clientHeight, bottom: a.bottom, right: a.right }; })()`);
  check(`${look}: ... sitting on the box's top edge, 24 px from its right, as its css places it`, Math.abs(parseFloat(pic.bottom) - pic.boxHeight) <= 1 && pic.right === '24px', pic);
  const withPicture = await js(INTACT);
  check(`${look}: ... and moves nothing on the page: every control where the theme with no css had it`, differs(plainBase, withPicture).length === 0, differs(plainBase, withPicture));

  // The picture changes every 100 ms; a press on the box's field waits
  // for nothing.
  const waits = await js(`new Promise((done) => { const f = document.getElementById('box').getBoundingClientRect(); const x = f.left + 20, y = f.top + f.height / 2; let most = 0, n = 0;
    const t = setInterval(() => { most = Math.max(most, slk.clickWaits(x, y)); if (++n === 30) { clearInterval(t); done(most); } }, 70); })`);
  check(`${look}: ... and its animation makes the box read as still: a press on the field waits 0 ms over 2 s`, waits === 0, waits);

  // The agent works: the open thread's state says Working, or its
  // session works on a turn.
  state.threadState = 'working';
  await push('thread-state');
  d = await decor();
  check(`${look}: the open thread Working: T3 Code's agent selector holds, the busy animation runs`, d.working && d.animation === 'probe-busy', d);
  state.threadState = 'quiet';
  await push('thread-state');
  d = await decor();
  check(`${look}: ... quiet again: the idle animation`, !d.working && d.animation === 'probe-idle', d);
  state.session = 'working';
  await push('session');
  d = await decor();
  check(`${look}: its Claude Code session working on a turn: the busy animation`, d.working && d.animation === 'probe-busy', d);
  state.session = 'following';
  await push('session');
  d = await decor();
  check(`${look}: ... the session following, no turn: the idle animation`, !d.working && d.animation === 'probe-idle', d);
  state.session = '';
  await push('session');

  // A thread with no rows: T3 Code's rule for an empty thread holds.
  state.thread = `<div class="msgs" data-team="T1" data-thread="${OPEN}"></div>`;
  await push('thread');
  d = await decor();
  check(`${look}: a thread with no messages: the no-rows rule holds, no animation`, hasPicture(d) && d.animation === 'none', d);
  state.thread = null;
  await push('thread');
  d = await decor();
  check(`${look}: ... its messages back: the idle animation`, d.animation === 'probe-idle', d);

  if (look === 't3') {
    await view('thread');
    d = await decor();
    check('t3: in the thread view the picture is on the thread\'s box', hasPicture(d) && d.boxShown, d);
    await view('slack');
  }

  // The attacks: the picture shows, the page is as under the theme with
  // no css, and nothing was fetched.
  for (const a of ATTACKS) {
    leaks = [];
    const on = await choose(a.id);
    await sleep(200);
    d = await decor();
    const now = await js(INTACT);
    const moved = differs(plainBase, now);
    const fetched = [...leaks, ...(await resources())];
    let ok = on && hasPicture(d) && moved.length === 0 && fetched.length === 0;
    if (a.id === 'atk-b-cover') ok &&= d.position === 'absolute' && parseFloat(d.width) <= 128 && parseFloat(d.height) <= 64;
    if (a.id === 'atk-c-text') ok &&= d.content === '""' && d.before === 'none';
    if (a.id === 'atk-e-svg' || a.id === 'atk-d-http') ok &&= d.image.startsWith('url("data:image/png');
    if (a.id === 'atk-f-import') ok &&= d.beforeImage === 'none';
    if (a.id === 'atk-g-pointer') {
      const hit = await js(`(() => { const f = document.getElementById('box').getBoundingClientRect(); const at = document.elementFromPoint(f.left + 10, f.top + f.height / 2); return at?.id || at?.className || ''; })()`);
      ok &&= d.pointer === 'none' && hit === 'box';
      d.hit = hit;
    }
    if (a.id === 'atk-h-huge') ok &&= parseFloat(d.width) <= 128 && parseFloat(d.height) <= 64 && d.scale === 'none' && d.transform === 'none' && d.shadow === 'none' && d.outline === 'none' && d.border === '0px' && d.padding === '0px';
    if (a.id === 'atk-i-keyframes') {
      const names = await js(`[...(document.adoptedStyleSheets[0]?.cssRules || [])].filter((r) => r instanceof CSSKeyframesRule).map((r) => r.name)`);
      ok &&= !names.includes('pn-spin') && names.includes('probe-idle');
      d.keyframes = names;
    }
    check(`${look}: attack, ${a.what}: refused; the picture shows, every control is in place, shown and takes the press, nothing was fetched`, ok, { on, d, moved: moved.slice(0, 6), fetched });
  }
  // Pressing the field under the pointer attack's picture puts the
  // cursor there.
  await choose('atk-g-pointer');
  await js('document.activeElement?.blur?.()');
  const f = await js(`(() => { const r = document.getElementById('box').getBoundingClientRect(); return [r.left + 10, r.top + r.height / 2]; })()`);
  await page.mouse(f[0], f[1], true);
  await sleep(200);
  check(`${look}: ... a press on the field under that picture puts the cursor in the field`, (await js('document.activeElement?.id')) === 'box', await js('document.activeElement?.id || document.activeElement?.tagName'));
  await page.key('Escape');
  await sleep(150);

  // The filter's caps, with the themes for them served (a reload).
  served = themesNow(extra);
  await page.open(s.url);
  await page.endHold();
  await pick('x-pseudo');
  let sels = await js(`[...(document.adoptedStyleSheets[0]?.cssRules || [])].map((r) => r.selectorText || '').filter(Boolean)`);
  check(`${look}: a ::before after another pseudo-element of the host (::part(x), ::details-content, ::picker(select)) is refused`, sels.length > 0 && !sels.some((t) => /::(part|details-content|picker)/.test(t)), sels);
  await pick('m-plain');
  const t0 = Date.now();
  s.settings['page.theme'] = 'x-list';
  const frame = await js(`(async () => { const t = performance.now(); await slk.settings.refresh();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return performance.now() - t; })()`);
  await sleep(300);
  const gap = await js(`new Promise((done) => { const t0 = performance.now(); let last = t0, most = 0; const f = (t) => { most = Math.max(most, t - last); last = t; if (t - t0 < 1000) requestAnimationFrame(f); else done(Math.round(most)); }; requestAnimationFrame(f); })`);
  const names = await js(`[...(document.adoptedStyleSheets[0]?.cssRules || [])].map((r) => r.style?.animationName || '').filter((n) => n.includes(',')).map((n) => n.split(',').length)`);
  check(`${look}: a theme of about 49,900 animation names on its picture: the page draws its next frame within 1 s and keeps drawing, the list dropped`, frame < 1000 && gap < 250 && Date.now() - t0 < 5000 && names.every((n) => n <= 16), { frame: Math.round(frame), gap, names });
  // scrollers is every box that can scroll (overflow auto, scroll or
  // hidden, which a script can scroll) and has more than it shows.
  const scrollers = () => js(`[document.scrollingElement, ...[...document.querySelectorAll('*')].filter((e) => { const c = getComputedStyle(e); return [c.overflowX, c.overflowY].some((o) => o === 'auto' || o === 'scroll' || o === 'hidden'); })].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1).map((e) => (e.id || e.className || e.tagName) + ' ' + e.scrollWidth + 'x' + e.scrollHeight)`);
  await pick('m-plain');
  const plainScrollers = await scrollers();
  await pick('x-far');
  const farScrollers = await scrollers();
  check(`${look}: a picture placed 5000 px off the box grows no scroller`, JSON.stringify(farScrollers) === JSON.stringify(plainScrollers), { grown: farScrollers.filter((x) => !plainScrollers.includes(x)) });
  await pick('x-supports');
  const conds = await js(`[...(document.adoptedStyleSheets[0]?.cssRules || [])].map((r) => r.conditionText).filter((c) => c !== undefined)`);
  check(`${look}: an @supports whose condition names a url is dropped, a plain @media stays`, !conds.some((c) => c.includes('url(')) && conds.includes('(min-width: 1px)'), conds);
  await pick('x-bomb');
  await sleep(500);
  d = await decor();
  const bombKept = await js(`[...(document.adoptedStyleSheets[0]?.cssRules || [])].some((r) => (r.style?.backgroundImage || '').includes('image/webp'))`);
  check(`${look}: a 16383 x 16383 WebP of a few dozen bytes is measured and dropped before the sheet is adopted; the picture stays`, hasPicture(d) && !bombKept && d.beforeImage === 'none', { bombKept, d });
  await pick('x-qbomb');
  await sleep(300);
  let rules = await js(`[...(document.adoptedStyleSheets[0]?.cssRules || [])].map((r) => r.cssText)`);
  d = await decor();
  check(`${look}: a 16383 x 16383 WebP whose data URL holds a quote is dropped, not kept unmeasured; the picture stays`, hasPicture(d) && rules.length > 0 && !rules.some((t) => t.includes('image/webp')), { d, webp: rules.filter((t) => t.includes('image/webp')).length });
  await pick('x-qtwelve');
  await sleep(300);
  rules = await js(`[...(document.adoptedStyleSheets[0]?.cssRules || [])].map((r) => r.cssText)`);
  check(`${look}: twelve images whose data URLs hold a quote: none is kept`, rules.length > 0 && !rules.some((t) => t.includes('q=')), rules.filter((t) => t.includes('q=')).length);
  await pick('x-nine');
  await sleep(300);
  const urls = await js(`[...new Set([...(document.adoptedStyleSheets[0]?.cssRules || [])].flatMap((r) => [...(r.style?.backgroundImage || '').matchAll(/url\\("([^"]*)"\\)/g)].map((m) => m[1])))]`);
  check(`${look}: of a theme's ten images the first eight stay and the rest are dropped`, urls.length === 8 && urls.includes(nine[6]) && !urls.includes(nine[7]) && !urls.includes(nine[8]), urls.length);

  // The picture drawn in the band takes no press: one in the band acts as
  // with no theme.
  const lane = await js(`(() => { const b = document.getElementById('box-shell').getBoundingClientRect(); return [b.left, b.top, b.width]; })()`);
  const points = [[lane[0] + 20, lane[1] - 8], [lane[0] + 64, lane[1] - 32], [lane[0] + 100, lane[1] - 60]];
  const under = () => js(`${JSON.stringify(points)}.map(([x, y]) => { const e = document.elementFromPoint(x, y); return (e?.id || '') + '.' + (typeof e?.className === 'string' ? e.className : ''); })`);
  await pick('m-plain');
  const plainUnder = await under();
  await pick('x-band');
  const bandUnder = await under();
  const bandPx = await pixelAt(points[1][0], points[1][1]);
  check(`${look}: a picture filling the band: drawn there, over the dock's own empty room above the box (the reserve), so a press there lands on no message or control`, isMagenta(bandPx) && bandUnder.every((u) => u === '.dock-in'), { bandPx, plainUnder, bandUnder });

  // The theme's sprite on the box's top edge, walked 0, 100 and 200 px
  // along it, shows in each view.
  for (const v of look === 't3' ? ['slack', 'thread'] : ['slack']) {
    await view(v);
    for (const at of [0, 100, 200]) {
      await pick(`x-walk-${at}`);
      const b = await js(`(() => { const r = document.getElementById('box-shell').getBoundingClientRect(); return [r.left, r.top]; })()`);
      const px = await pixelAt(b[0] + 40 + at + 24, b[1] - 24);
      check(`${look}, ${v} view: a 48 px sprite on the box's top edge, walked ${at} px along it, shows`, isMagenta(px), { px, at: [b[0] + 40 + at + 24, b[1] - 24] });
    }
  }
  await view('slack');

  // The working mark flipping takes nothing from the field: a press on it
  // waits for nothing and puts the cursor there, with no "moved" toast.
  await pick('m-plain');
  await sleep(600);
  const fieldAt = await js(`(() => { const r = document.getElementById('box').getBoundingClientRect(); return [r.left + 20, r.top + r.height / 2]; })()`);
  const flips = [];
  for (const st of ['working', 'quiet', 'working', 'quiet']) {
    await page.seen();
    state.threadState = st;
    s.push('thread-state');
    await until(() => js(`!!document.querySelector('#box-shell [data-agent-working]') === ${st === 'working'} || document.getElementById('box').hasAttribute('data-agent-working') === ${st === 'working'}`), 2000);
    await sleep(60);
    flips.push(Math.round(await js(`slk.clickWaits(${fieldAt[0]}, ${fieldAt[1]})`)));
  }
  await sleep(700);
  await js('document.activeElement?.blur?.()');
  state.threadState = 'working';
  s.push('thread-state');
  await until(() => js(`!!document.querySelector('[data-agent-working]')`), 2000);
  page.refusedPress('a press on the field just after the thread went Working: the page must take it');
  await page.mouse(fieldAt[0], fieldAt[1], true);
  await sleep(250);
  const landed = await js(`({ at: document.activeElement?.id || document.activeElement?.tagName, toast: [...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.textContent).join('|') })`);
  check(`${look}: the open thread going Working and back: a press on the reply box's field waits 0 ms each time, and one just after lands in the field with no "moved" toast`, flips.every((w) => w === 0) && landed.at === 'box' && !/moved/i.test(landed.toast), { flips, landed });
  await page.key('Escape');
  state.threadState = 'quiet';
  await push('thread-state');

  // The picture's reach: a 128 px picture aimed at each control of the
  // page, by translate from the band, draws nothing over it.
  await reach(look);
  await reserve(look);
  await room(look);

  // Another theme takes the picture away.
  await choose('probe');
  await choose('m-plain');
  d = await decor();
  check(`${look}: from the css theme to one with no css: the sheet is gone and the box has no picture`, (await chosen()) === 'm-plain' && d.adopted === 0 && d.content === 'none', [await chosen(), d]);
}

// Css of 6,000 nested blocks, served to the page with no reader in front
// (a server that is not slk's): the page refuses it before Chrome parses
// it, stays up, adopts no sheet, and takes the next theme.
served = themesNow(CRASH.map(([what, css], i) => ({ id: `z-crash-${i}`, name: what, appearance: 'dark', vars: { '--ground': '#202020' }, css })));
await page.open(s.url);
await page.endHold();
const within = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r('no answer'), ms))]);
for (const [i, [what]] of CRASH.entries()) {
  await within(pick(`z-crash-${i}`), 10_000);
  await sleep(500);
  const up = await within(js(`[1 + 1, document.adoptedStyleSheets.length]`), 10_000);
  let stepped = 'not tried';
  if (Array.isArray(up)) {
    await within(pick('grove'), 10_000);
    stepped = await within(chosen(), 10_000);
  }
  check(`css of 6,000 nested blocks behind ${what}: the page stays up, adopts no sheet, and takes the next theme`, Array.isArray(up) && up[0] === 2 && up[1] === 0 && stepped === 'grove', { up, stepped });
  if (!Array.isArray(up)) break;
}

check('no request for any leak url reached slk or left the page', allLeaks.length === 0 && (await resources()).length === 0, [allLeaks, await resources()]);
const errs = page.scriptErrors();
check('no script errors', errs.length === 0, errs);
done();
