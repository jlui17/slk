// The first paint shows the chosen theme (internal/gui/firstpaint.go,
// assets/themes.js; docs/fork.md, "The first paint shows the chosen
// theme"): on a first load and on a reload, every frame Chrome draws of
// the page has the ground of the theme that is chosen, under the Mode
// that is set, in a dark system and a light one. No frame shows the
// look's light tokens before a script runs, or Default before slk's
// themes are read. The colour is read from each frame's own pixels (a
// screencast, PNG), at a place of bare ground in the thread and in the
// Claude Code panel, in every frame from the navigation on: a frame has
// the chosen ground, or it is still the document before (a page of one
// colour no theme has, or on a reload the page as it stood).
// The root's own account, at every animation frame from the document's
// start, says the same of the script: it changes no colour as it runs.
// Run on lib.mjs's stub and headless Chrome; every name is invented,
// and the two theme files are the fixture's (fixture/themes/files). The
// look is the t3 look whatever the run's is, but for the rows of the slk
// look: a theme file that gives every variable, and one that leaves
// some out, which slk does not write there.
//
//   node tools/pagetest/first-paint.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, fixture } from './lib.mjs';

const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const fx = (n) => read('session', 'following', `${n}.html`);
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel', 'channel-box'].map((n) => [n, () => read('merged', 'thread', `${n}.html`)])),
  head: () => quiet('head'),
  thread: () => quiet('thread'),
  box: () => quiet('box'),
  pinned: () => fx('pinned'),
  'thread-state': () => fx('thread-state'),
  session: () => fx('session'),
};
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  firstView: true,
  action(b, res) {
    res.statusCode = 202;
    res.end();
  },
});
s.themes = JSON.parse(read('themes', 'answer.json'));
const page = await browser({ width: 1440, height: 900 });
const { js } = page;

// The root's account of each animation frame from the document's start:
// the ground the page would draw (--ground, as the stylesheets and the
// root's own style give it), and with it the inks and the raised ground
// (INKS), for the row that reads whether a frame can be read.
const INKS = ['--ground', '--ink', '--ink-bold', '--raised'];
await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
  const log = (window.__ground = []);
  const inks = (window.__inks = []);
  const tick = (now) => {
    const root = getComputedStyle(document.documentElement);
    log.push(root.getPropertyValue('--ground').trim());
    inks.push(${JSON.stringify(INKS)}.map((v) => root.getPropertyValue(v).trim()).join('|'));
    if (now < 2500) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})()` });

// coloursOf reads a frame's pixels: the colour at each place, a share of
// the frame's width and height. The settled page decodes it, after the
// frames were taken (its policy lets a data: image in).
const PLACES = { thread: [0.45, 0.8], panel: [0.85, 0.55] };
const coloursOf = async (png) => JSON.parse(await js(`new Promise((done) => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0); const at = ([fx, fy]) => '#' + [...x.getImageData(Math.round(fx * i.width), Math.round(fy * i.height), 1, 1).data].slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join(''); done(JSON.stringify(Object.fromEntries(Object.entries(${JSON.stringify(PLACES)}).map(([k, p]) => [k, at(p)])))); }; i.src = 'data:image/png;base64,${png}'; })`));

// frames runs go (a navigation) under a screencast and gives every frame
// Chrome drew from then on: its time on the new document's clock and the
// colour at each place, with the root's account.
async function frames(go) {
  const shots = [];
  const stop = page.listen((m) => {
    if (m.method !== 'Page.screencastFrame') return;
    shots.push({ wall: m.params.metadata.timestamp * 1000, png: m.params.data });
    page.cdp('Page.screencastFrameAck', { sessionId: m.params.sessionId }).catch(() => {});
  });
  await page.cdp('Page.startScreencast', { format: 'png', everyNthFrame: 1, maxWidth: 1440, maxHeight: 900 });
  await sleep(250);
  const t0 = Date.now();
  await go();
  await sleep(1000);
  await page.cdp('Page.stopScreencast');
  stop();
  const origin = await js('performance.timeOrigin');
  const seen = [];
  for (const f of shots.filter((f) => f.wall >= t0 - 5)) seen.push({ t: Math.round(f.wall - origin), ...(await coloursOf(f.png)) });
  // The ground the settled page gives, as a colour of the screen.
  const ground = await js(`(() => { const c = document.createElement('canvas'); c.width = c.height = 1; const x = c.getContext('2d'); x.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--ground').trim(); x.fillRect(0, 0, 1, 1); return '#' + [...x.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join(''); })()`);
  return { seen, ground, root: [...new Set(await js('window.__ground'))], theme: await js('document.documentElement.dataset.theme') };
}
// holds says every frame shows the chosen ground at both places, or is
// still the document before (before, its colour), and that one frame
// shows the chosen ground.
const holds = (r, before) => {
  const is = (f, colour) => f.thread === colour && f.panel === colour;
  return r.seen.some((f) => is(f, r.ground)) && r.seen.every((f) => is(f, r.ground) || is(f, before));
};
const told = (r) => ({ ground: r.ground, frames: r.seen.map((f) => `${f.t} ms ${f.thread} ${f.panel}`), root: r.root });
// BEFORE is the page a first load starts from: one colour that no theme
// has, so a frame of it is told from a frame of the page.
const BEFORE = '#ff00ff';
const blank = `data:text/html,<body style="background:${encodeURIComponent(BEFORE)}">`;

// ---------- each choice, on a first load and on a reload ----------
const CASES = [
  ['Default, Mode system, a dark system', 'dark', {}, 'dark'],
  ['Default, Mode system, a light system', 'light', {}, 'light'],
  ['Default, Mode dark, a light system', 'light', { 'page.mode': 'dark' }, 'dark'],
  ['Default, Mode light, a dark system', 'dark', { 'page.mode': 'light' }, 'light'],
  ['a dark theme file (Harbor Night), a dark system', 'dark', { 'page.theme': 'harbor-night' }, 'dark'],
  ['a dark theme file (Harbor Night), a light system', 'light', { 'page.theme': 'harbor-night' }, 'dark'],
  ['a light theme file (Paper Light), a dark system', 'dark', { 'page.theme': 'paper-light' }, 'light'],
  ['a built-in theme (T3 Chat), Mode system, a dark system', 'dark', { 'page.theme': 't3-chat' }, 'dark'],
  ['a built-in theme (T3 Chat), Mode system, a light system', 'light', { 'page.theme': 't3-chat' }, 'light'],
  ['a built-in theme (T3 Chat), Mode dark, a light system', 'light', { 'page.theme': 't3-chat', 'page.mode': 'dark' }, 'dark'],
  ['a dark theme file (Harbor Night) in the slk look, a light system', 'light', { 'page.look': 'slk', 'page.theme': 'harbor-night' }, 'dark'],
];
const grounds = {};
for (const [name, system, settings, appearance] of CASES) {
  s.settings = { 'page.look': 't3', ...settings };
  await page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: system }] });
  await page.open(blank);
  const cold = await frames(async () => {
    await page.cdp('Network.clearBrowserCache').catch(() => {});
    await page.open(s.url);
  });
  check(`${name}, a first load: every frame from the navigation on has the chosen ground, or is still the page before`, holds(cold, BEFORE) && cold.ground !== BEFORE && cold.theme === appearance, told(cold));
  check(`... and the script changes no colour as it runs: the root's --ground is one value at every animation frame`, cold.root.length === 1, cold.root);
  const again = await frames(() => page.reload());
  check(`${name}, a reload: every frame from the reload on has the chosen ground`, holds(again, cold.ground) && again.theme === appearance && again.ground === cold.ground, told(again));
  check(`... and the root's --ground is one value at every animation frame`, again.root.length === 1, again.root);
  grounds[name] = cold.ground;
}
check('the choices are told apart: Default dark, Default light, the two theme files and the built-in theme in dark and in light give six grounds', new Set(Object.values(grounds)).size === 6, grounds);

// ---------- a theme file that leaves roles out, in the slk look ----------
// The slk look has one palette, a dark one, and a theme file gives only
// the variables its roles name: Paper Light is light and names no role
// that gives --raised. slk writes a theme file's colours for the first
// paint of the slk look only when the file gives every variable; one
// that leaves any out is drawn as before, in the look's own palette
// until the script has the themes and fills the rest with the t3
// look's values. No frame mixes the two: at every animation frame the
// body's ink and the bold ink can be read on the ground, and the ink on
// the raised ground.
{
  // contrasts is, for each set of colours the root had at an animation
  // frame, the contrast of each pair (WCAG's ratio), the colours as the
  // screen has them (a canvas).
  const contrasts = () => js(`(() => {
    const c = document.createElement('canvas'); c.width = c.height = 1;
    const x = c.getContext('2d', { willReadFrequently: true });
    const lum = (colour) => {
      x.clearRect(0, 0, 1, 1); x.fillStyle = '#000'; x.fillStyle = colour; x.fillRect(0, 0, 1, 1);
      const [r, g, b] = [...x.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((p, q) => q - p); return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100; };
    return [...new Set(window.__inks)].map((set) => { const [ground, ink, bold, raised] = set.split('|'); return { ground, ink, bold, raised, inkOnGround: ratio(ink, ground), boldOnGround: ratio(bold, ground), inkOnRaised: ratio(ink, raised) }; });
  })()`);
  const READABLE = 4.5;
  // themed waits until the script has shown the theme (the root names
  // its appearance and has the theme's ground), and two frames more.
  const themed = async (ground) => {
    for (const end = Date.now() + 5000; Date.now() < end; await sleep(40)) {
      if (await js(`!!document.documentElement.dataset.theme && getComputedStyle(document.documentElement).getPropertyValue('--ground').trim() === '${ground}'`)) break;
    }
    await js('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(0))))');
  };
  const readable = (sets) => sets.length > 0 && sets.every((c) => c.inkOnGround >= READABLE && c.boldOnGround >= READABLE && c.inkOnRaised >= READABLE);
  s.settings = { 'page.look': 'slk', 'page.theme': 'paper-light' };
  await page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await page.open(blank);
  await page.cdp('Network.clearBrowserCache').catch(() => {});
  await page.open(s.url);
  await themed('#faf8f2');
  const cold = await contrasts();
  const paper = await js(`getComputedStyle(document.documentElement).getPropertyValue('--ground').trim()`);
  check(`a light theme file that leaves roles out (Paper Light) in the slk look, a first load: at every animation frame the ink and the bold ink are at least ${READABLE}:1 on the ground and the ink at least ${READABLE}:1 on the raised ground, and the page ends in the theme`, readable(cold) && paper === '#faf8f2' && cold.at(-1).ground === paper, cold);
  await page.reload();
  await themed('#faf8f2');
  const again = await contrasts();
  check('... and on a reload', readable(again) && again.at(-1).ground === paper, again);

  // A file that gives every variable, with one colour Chrome does not
  // take (Snow: the text's, a comma short, which slk's pattern passes).
  // slk writes such a file inside one condition of all its colours, so
  // the browser takes the file whole or not at all: taken in part, its
  // white ground stood under the slk look's own ink.
  const snow = JSON.parse(read('first-paint', 'snow-missing-comma.json'));
  const themes = s.themes;
  s.themes = { ...themes, themes: [...themes.themes, snow] };
  s.settings = { 'page.look': 'slk', 'page.theme': snow.id };
  await page.open(blank);
  await page.cdp('Network.clearBrowserCache').catch(() => {});
  await page.open(s.url);
  await themed('#ffffff');
  const whole = await contrasts();
  const refused = await js(`!CSS.supports('color', ${JSON.stringify(snow.vars['--ink-bold'])}) && CSS.supports('color', ${JSON.stringify(snow.vars['--ground'])})`);
  check(`a light theme file that gives every variable, one of them a colour Chrome refuses (Snow) in the slk look, a first load: at every animation frame the ink and the bold ink are at least ${READABLE}:1 on the ground and the ink at least ${READABLE}:1 on the raised ground, and the page ends in the theme`, refused && readable(whole) && whole.at(-1).ground === '#ffffff', whole);
  await page.reload();
  await themed('#ffffff');
  const wholeAgain = await contrasts();
  check('... and on a reload', readable(wholeAgain) && wholeAgain.at(-1).ground === '#ffffff', wholeAgain);
  s.themes = themes;
}

// ---------- the theme changed, then a reload ----------
// No copy of the stylesheet stays: the first frame after the reload has
// the new theme, and after a change of the Mode too.
{
  s.settings = { 'page.look': 't3' };
  await page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  await page.open(s.url);
  const was = grounds['Default, Mode system, a dark system'];
  s.settings = { 'page.look': 't3', 'page.theme': 'harbor-night' };
  const night = await frames(() => page.reload());
  check('the theme changed from Default to a theme file, then a reload: every frame has the new theme\'s ground or is still the page before, and the new page\'s root says the new ground from its first animation frame', holds(night, was) && night.ground === grounds['a dark theme file (Harbor Night), a dark system'] && night.ground !== was && night.root.length === 1, { was, ...told(night) });
  s.settings = { 'page.look': 't3', 'page.mode': 'light' };
  const light = await frames(() => page.reload());
  check('the theme back to Default and the Mode to light, then a reload: every frame has Default\'s light ground or is still the page before, and the new page\'s root says it from its first animation frame', holds(light, night.ground) && light.ground === grounds['Default, Mode light, a dark system'] && light.root.length === 1, told(light));
}

// ---------- no style in the page, and one request ----------
{
  const html = await (await fetch(s.url)).text();
  check('the page links first-paint.css after its other stylesheets and holds no style of its own: no style element and no style attribute', /<link rel="stylesheet" href="first-paint\.css">\n<script /.test(html) && !/<style|\sstyle=/.test(html), html.match(/<link rel="stylesheet" href="first-paint\.css">[^\n]*\n[^\n]{0,40}/)?.[0]);
  check('no script errors', page.scriptErrors().length === 0, page.scriptErrors());
}
done();
// page-test: areas=look
