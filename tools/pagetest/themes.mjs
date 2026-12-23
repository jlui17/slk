// Theme files (themes.js, pagethemes.go): Ctrl+Y steps through Light,
// Dark, then the reader's theme files in name order, names each in the
// key line, and the page's colours become the file's, in both looks; a
// variable a file gives no colour for takes the t3 look's built-in of
// the file's appearance. The choice survives a reload, a file that is
// gone falls back to the system's built-in, a file slk skipped is named
// with why, and a theme's name shows as text. The stub serves what slk's
// GET themes answers for the invented files in fixture/themes/files
// (fixture/themes/answer.json, written by TestThemesFixture).
//
//   node tools/pagetest/themes.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import path from 'node:path';
import { stub, browser, check, done, sleep, fixture, confirmed } from './lib.mjs';

const FIX = fixture('themes');
const ANSWER = JSON.parse(fs.readFileSync(path.join(FIX, 'answer.json'), 'utf8'));
const file = (id) => JSON.parse(fs.readFileSync(path.join(FIX, 'files', `${id}.json`), 'utf8'));
const NIGHT = file('harbor-night');
const PAPER = file('paper-light');
const SCENE = fixture('scenes');

// served is the answer the stub gives now: a check takes a file away
// or adds one.
let served = ANSWER;
const part = (name) => {
  const f = path.join(SCENE, 'thread', `${name}.html`);
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
};
const slk = await stub({
  part,
  parts: ['head', 'thread', 'box', 'list', 'channel-head', 'channel', 'channel-box'],
  other: (name, req, res) => {
    if (req.method !== 'GET' || name !== 'themes') return false;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(served));
    return true;
  },
});

const tab = await browser({ width: 1200, height: 800 });
const { cdp, js } = tab;
const settle = () => sleep(250);
const key = async (k, o) => {
  await tab.key(k, o);
  await settle();
};
const system = (theme) => cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
async function load() {
  await tab.open(slk.url);
  await tab.seen();
  await tab.endHold();
}
const toast = () => js(`document.querySelector('.toast')?.title || ''`);
// named is the newest confirmation, the theme's name: a toast in the t3
// look, whose title has no last full stop (put back here), the key line's
// word in the slk look.
// In the slk look the name shows in the key line, once a failure said
// there has gone (toasts.js: no confirmation takes a failure's place).
const named = async () => {
  for (const end = Date.now() + 5000; Date.now() < end && !/^Theme: /.test((await confirmed(tab)).at(-1) || ''); await sleep(40));
  return ((await confirmed(tab)).at(-1) || '').replace(/[^.]$/, '$&.');
};
// now is what the page shows: its root's look and theme, the stored id,
// each named variable as the root computes it, and the page's ground.
const now = (vars = []) =>
  js(`(() => {
    const r = document.documentElement, cs = getComputedStyle(r);
    const id = document.cookie.split('; ').find((c) => c.startsWith('slk.page.theme='))?.slice(15) || null;
    return { look: r.dataset.look, theme: r.dataset.theme, id, scheme: cs.colorScheme, ground: getComputedStyle(document.body).backgroundColor,
      inline: r.style.length, vars: Object.fromEntries(${JSON.stringify(vars)}.map((n) => [n, cs.getPropertyValue(n).trim()])) };
  })()`);
const rgb = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;

if (tab.preset) await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier: tab.preset });
await system('light');
await load();
await cdp('Network.clearBrowserCookies');
await load();

check('a file slk skipped is named, with why, in the key line', (await toast()) === 'Theme file skipped. broken.json: Its JSON does not parse.', await toast());

for (const look of ['t3', 'slk']) {
  if ((await now()).look !== look) await key('e', { ctrl: true });
  let r = await now();
  check(`${look}: the page opens on the system's built-in, Light, with no colour of its own`, r.look === look && r.theme === 'light' && r.id === null && r.inline === 0, r);

  await key('y', { ctrl: true });
  r = await now();
  check(`${look}: Ctrl+Y goes to Dark, and names it`, r.theme === 'dark' && r.id === 'dark' && r.inline === 0 && (await named()) === 'Theme: Dark.', [r, await named()]);

  await key('y', { ctrl: true });
  const nightVars = ['--ground', '--sunk', '--card', '--ink-bold', '--ink-muted', '--line', '--blue', '--amber', '--amber-wash'];
  r = await now(nightVars);
  const want = { '--ground': NIGHT.colors.canvas, '--sunk': NIGHT.colors.sidebar, '--card': NIGHT.colors.surface, '--ink-bold': NIGHT.colors.text, '--ink-muted': NIGHT.colors.textMuted, '--line': NIGHT.colors.border, '--blue': NIGHT.colors.accent, '--amber': NIGHT.colors.warningForeground, '--amber-wash': NIGHT.colors.warningSurface };
  check(`${look}: Ctrl+Y again reaches the first file, Harbor Night, and names it`, r.id === 'harbor-night' && (await named()) === 'Theme: Harbor Night.', [r.id, await named()]);
  check(`${look}: ... its colours are the file's, dark, and the page's ground is its canvas`, JSON.stringify(r.vars) === JSON.stringify(want) && r.theme === 'dark' && r.scheme === 'dark' && r.ground === rgb(NIGHT.colors.canvas), [r, want]);

  await load();
  r = await now(['--ground']);
  check(`${look}: ... a reload keeps it`, r.id === 'harbor-night' && r.vars['--ground'] === NIGHT.colors.canvas && r.ground === rgb(NIGHT.colors.canvas), r);

  await key('y', { ctrl: true });
  r = await now(['--ground', '--sunk', '--blue', '--ink-bold', '--amber-dot', '--on-primary']);
  check(`${look}: Ctrl+Y reaches the short form file, Paper Light, light, with its seeds and colours`,
    r.id === 'paper-light' && r.theme === 'light' && (await named()) === 'Theme: Paper Light.' && r.vars['--ground'] === PAPER.canvas && r.vars['--blue'] === PAPER.accent &&
      r.vars['--ink-bold'] === PAPER.colors.text && r.vars['--amber-dot'] === PAPER.colors.warning && r.ground === rgb(PAPER.canvas), [r, await toast()]);
  check(`${look}: ... its named colour is dropped (the list takes the canvas), and a role it lacks takes the t3 look's light value`, r.vars['--sunk'] === PAPER.canvas && r.vars['--on-primary'] === '#ffffff', r.vars);

  await key('y', { ctrl: true });
  r = await now();
  check(`${look}: Ctrl+Y after the last file is Light again, the system's: nothing stored, no colour of its own`, r.theme === 'light' && r.id === null && r.inline === 0 && (await named()) === 'Theme: Light.', [r, await named()]);
}

// A file that is gone: the page shows the system's built-in.
await key('y', { ctrl: true });
await key('y', { ctrl: true });
check('the reader picks Harbor Night again', (await now()).id === 'harbor-night', await now());
served = { ...ANSWER, themes: ANSWER.themes.filter((t) => t.id !== 'harbor-night'), skipped: [] };
await load();
let r = await now();
check('a file taken away: the page falls back to the system\'s Light, with no colour of its own', r.theme === 'light' && r.inline === 0 && r.ground !== rgb(NIGHT.colors.canvas), r);
await key('y', { ctrl: true });
r = await now();
check('... and Ctrl+Y goes on from Light', r.id === 'dark' && r.theme === 'dark', r);
await system('dark');
await key('y', { ctrl: true });
check('... to the files left, and Light, Dark around again', (await now()).id === 'paper-light', await now());

// A name is shown as text, whatever it holds.
served = { ...ANSWER, skipped: [], themes: [{ id: 'marked-up', name: '<img src=x id=injected> Marked', appearance: 'dark', vars: { '--ground': '#202020' } }] };
await load();
await cdp('Network.clearBrowserCookies');
await load();
await key('y', { ctrl: true }); // from Dark, the system's, to the file
r = await now(['--ground']);
check('a name with markup shows as its text, and makes no element', (await named()) === 'Theme: <img src=x id=injected> Marked.' && !(await js(`!!document.getElementById('injected')`)) && r.vars['--ground'] === '#202020', [await named(), r]);

// Many files skipped: the line names three, each name cut short, and
// counts the rest, so its length has a bound and the page stays quick:
// fitting the line to the key line (toasts.js, fit) measures it once for
// each of its words at most, and the words do not grow with the files.
// The row counts those measures. It was a time (under 50 ms), which a
// busy machine failed with the same work done.
served = { ...ANSWER, themes: [], skipped: Array.from({ length: 2000 }, (_, i) => ({ file: `${'a-long-theme-file-name-'.repeat(4)}${i}.json`, why: 'Its JSON does not parse.' })) };
await load();
const line = await toast();
const fitted = await js(`(() => {
  const words = document.querySelector('.toast > span');
  const width = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollWidth').get;
  let measures = 0;
  Object.defineProperty(words, 'scrollWidth', { configurable: true, get() { measures++; return width.call(this); } });
  dispatchEvent(new Event('resize'));
  delete words.scrollWidth;
  return { measures, words: document.querySelector('.toast').title.split(' ').length };
})()`);
check('2,000 files skipped: the line names three, each name cut to 40 characters, and the rest as a count', line.startsWith('Theme files skipped. ') && line.endsWith(' And 1997 more.') && line.length < 300 && (line.match(/…: /g) || []).length === 3, [line.length, line]);
check('... and fitting it to the key line measures the line once for each of its words at most, 40 words or fewer however many files were skipped', fitted.measures >= 1 && fitted.measures <= fitted.words && fitted.words <= 40, fitted);

// No theme route (an older slk): Light and Dark alone, as before.
served = null;
await load();
await cdp('Network.clearBrowserCookies');
await load();
await key('y', { ctrl: true });
await key('y', { ctrl: true });
r = await now();
check('with no theme files Ctrl+Y goes Light, then Dark, the system\'s, as before', r.theme === 'dark' && r.id === null, r);

const errs = tab.scriptErrors();
check('no script errors', errs.length === 0, errs);
done();
