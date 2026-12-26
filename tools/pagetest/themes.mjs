// Themes (themes.js, pagethemes.go, builtinthemes.go): the theme slk
// keeps as a setting paints the page. A theme file's colours become the
// page's, in both looks, and a variable the file gives no colour for
// takes the t3 look's built-in of the file's appearance; a built-in
// theme with colours of its own (T3 Code's five) follows the system
// between its light and its dark, and every text of the page reads at
// 4.5:1 or more in each; the choice survives a reload; a theme whose
// file is gone shows System; a theme's name shows as text; and
// thousands of files slk skipped keep Settings quick. The stub serves
// what slk's GET themes answers for the invented files in
// fixture/themes/files (fixture/themes/answer.json, written by
// TestThemesFixture). Choosing, adding and removing a theme in Settings
// is settings.mjs's.
//
//   tools/page-test.sh themes
import fs from 'node:fs';
import path from 'node:path';
import { stub, browser, check, done, sleep, fixture, MEASURE } from './lib.mjs';

const FIX = fixture('themes');
const ANSWER = JSON.parse(fs.readFileSync(path.join(FIX, 'answer.json'), 'utf8'));
const file = (id) => JSON.parse(fs.readFileSync(path.join(FIX, 'files', `${id}.json`), 'utf8'));
const NIGHT = file('harbor-night');
const PAPER = file('paper-light');
const SCENE = fixture('scenes');

const part = (name) => {
  const f = path.join(SCENE, 'thread', `${name}.html`);
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
};
const slk = await stub({ part, parts: ['head', 'thread', 'box', 'list', 'channel-head', 'channel', 'channel-box'] });
slk.themes = ANSWER;
// This file sets the look, whatever the run's.
slk.settingDefaults['page.look'] = 't3';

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
}
// take makes id the theme slk keeps and has the page read it, as a
// choice made in another page shows here (settings.js).
async function take(id) {
  if (id === 'default') delete slk.settings['page.theme'];
  else slk.settings['page.theme'] = id;
  await js('slk.settings.refresh()');
  await settle();
}
// mode makes m the Mode slk keeps, the same way.
async function mode(m) {
  if (m === 'system') delete slk.settings['page.mode'];
  else slk.settings['page.mode'] = m;
  await js('slk.settings.refresh()');
  await settle();
}
// now is what the page shows: its root's look and theme, the theme's
// id, each named variable as the root computes it, and the page's ground.
const now = (vars = []) =>
  js(`(() => {
    const r = document.documentElement, cs = getComputedStyle(r);
    return { look: r.dataset.look, theme: r.dataset.theme, id: r.dataset.themeId, scheme: cs.colorScheme, ground: getComputedStyle(document.body).backgroundColor,
      inline: r.style.length, cookie: document.cookie.includes('slk.page.theme'), vars: Object.fromEntries(${JSON.stringify(vars)}.map((n) => [n, cs.getPropertyValue(n).trim()])) };
  })()`);
const rgb = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;

await system('light');
await load();

// ---------- slk answers before the page's later scripts ran ----------
// toasts.js is served 400 ms late, as a busy machine does: themes.js has
// slk's answer by then, with the scripts after it yet to run. No script
// throws, and Settings names the file slk skipped (the key line's note
// of it, which needed toasts.js, went when Settings came).
slk.slowFile = ['toasts.js', 400];
await load();
slk.slowFile = null;
await key(',');
const early = await js(`[...document.querySelectorAll('.st-broken .txt')].map((b) => b.textContent)`);
check("slk answers the themes before the page's later scripts ran (toasts.js comes 400 ms late): Settings names the skipped file, and no script throws", early.length === 1 && early[0].startsWith('broken.json does not load. Its JSON does not parse.') && !tab.scriptErrors().length, [early, tab.scriptErrors()]);
await key('Escape');

// ---------- a theme file's colours ----------
for (const look of ['t3', 'slk']) {
  if ((await now()).look !== look) await key('e', { ctrl: true });
  await take('default');
  let r = await now();
  // Default is the look's own stylesheet: the t3 look's follows the
  // Mode, the slk look's is one palette, dark.
  const own = look === 'slk' ? 'dark' : 'light';
  check(`${look}: the page opens on Default under the Mode System, ${look === 'slk' ? 'dark, the one palette the slk look has' : 'light here'}, with no colour of its own`, r.look === look && r.theme === own && r.id === 'default' && r.inline === 0, r);

  await mode('dark');
  r = await now();
  check(`${look}: the Mode Dark over Default is the stylesheet's own dark: no colour on the root`, r.theme === 'dark' && r.id === 'default' && r.inline === 0, r);
  await take('ocean');
  r = await now(['--ground']);
  check(`${look}: ... and over a palette, its dark colours though the system is light`, r.theme === 'dark' && r.id === 'ocean' && r.vars['--ground'] === ANSWER.builtin.find((t) => t.id === 'ocean').dark['--ground'], r);
  await take('paper-light');
  r = await now(['--ground']);
  check(`${look}: ... and a theme file with one appearance shows it whatever the Mode says: Paper Light is light under Dark`, r.theme === 'light' && r.vars['--ground'] === PAPER.canvas, r);
  await mode('system');

  await take('harbor-night');
  const nightVars = ['--ground', '--sunk', '--card', '--ink-bold', '--ink-muted', '--line', '--blue', '--amber', '--amber-wash'];
  r = await now(nightVars);
  const want = { '--ground': NIGHT.colors.canvas, '--sunk': NIGHT.colors.sidebar, '--card': NIGHT.colors.surface, '--ink-bold': NIGHT.colors.text, '--ink-muted': NIGHT.colors.textMuted, '--line': NIGHT.colors.border, '--blue': NIGHT.colors.accent, '--amber': NIGHT.colors.warningForeground, '--amber-wash': NIGHT.colors.warningSurface };
  check(`${look}: a theme file's colours are the page's, dark, and the page's ground is its canvas`, r.id === 'harbor-night' && JSON.stringify(r.vars) === JSON.stringify(want) && r.theme === 'dark' && r.scheme === 'dark' && r.ground === rgb(NIGHT.colors.canvas), [r, want]);

  await load();
  r = await now(['--ground']);
  check(`${look}: ... a reload keeps it, with no cookie: slk wrote the theme on the page`, r.id === 'harbor-night' && r.vars['--ground'] === NIGHT.colors.canvas && r.ground === rgb(NIGHT.colors.canvas) && !r.cookie, r);

  await take('paper-light');
  r = await now(['--ground', '--sunk', '--blue', '--ink-bold', '--amber-dot', '--on-primary']);
  check(`${look}: the short form file, Paper Light, is light, with its seeds and colours`,
    r.id === 'paper-light' && r.theme === 'light' && r.vars['--ground'] === PAPER.canvas && r.vars['--blue'] === PAPER.accent &&
      r.vars['--ink-bold'] === PAPER.colors.text && r.vars['--amber-dot'] === PAPER.colors.warning && r.ground === rgb(PAPER.canvas), r);
  check(`${look}: ... its named colour is dropped (the list takes the canvas), and a role it lacks takes the t3 look's light value`, r.vars['--sunk'] === PAPER.canvas && r.vars['--on-primary'] === '#ffffff', r.vars);

  await take('default');
  r = await now();
  check(`${look}: Default again: no colour of its own`, r.theme === own && r.id === 'default' && r.inline === 0, r);
}
await key('e', { ctrl: true });

// ---------- the built-in themes with colours of their own ----------
// Under the Mode System each follows the system between its light and
// its dark palette, and
// every text of the page reads at 4.5:1 or more in each.
const lowest = [];
for (const b of ANSWER.builtin) {
  for (const appearance of ['light', 'dark']) {
    await system(appearance);
    await take(b.id);
    await tab.mouse(5, 5, false);
    const r = await now(['--ground', '--blue', '--ink-bold']);
    const p = b[appearance];
    check(`${b.name}, ${appearance}: the page takes its ${appearance} palette`, r.id === b.id && r.theme === appearance && r.vars['--ground'] === p['--ground'] && r.vars['--blue'] === p['--blue'] && r.vars['--ink-bold'] === p['--ink-bold'], [r, p['--ground']]);
    // The page as it loads, then with a message selected (the selection's
    // fill under its text), then under Settings (the panel, the cursor's
    // fill, every theme's picture).
    let low = Infinity;
    for (const [scene, keys, name] of [['the page', [], ''], ['a message selected', ['j'], '-selected'], ['Settings open', [','], '-settings']]) {
      for (const k of keys) await key(k);
      // A custom theme's picture is in its file's colours, not this theme's.
      await js("for (const c of document.querySelectorAll('.st-cell[data-theme]')) if (!slk.themes.builtin().some((x) => x.id === c.dataset.theme)) c.querySelector('.st-pic').style.visibility = 'hidden'");
      const m = await js(MEASURE);
      await js("for (const p of document.querySelectorAll('.st-pic')) p.style.visibility = ''");
      const bad = m.filter((x) => !(x.ratio >= 4.5));
      low = Math.min(low, ...m.map((x) => x.ratio));
      const there = name === '-selected' ? m.some((x) => x.kind === 'selected') : name === '-settings' ? m.some((x) => x.el.includes('st-nm')) : true;
      check(`${b.name}, ${appearance}, ${scene}: every text is 4.5:1 or more (${m.length} measured)`, m.length > 0 && there && bad.length === 0, there ? bad.slice(0, 8) : 'the scene did not show');
      await tab.shot(`theme-${b.id}-${appearance}${name}.png`);
    }
    await key('Escape');
    await key('Escape');
    lowest.push(`${b.id} ${appearance} ${low}`);
  }
}
console.log(`CONTRAST built-in themes, the lowest of each: ${lowest.join(', ')}`);
await system('light');
await take('default');

// ---------- a file that is gone ----------
await take('harbor-night');
check('the reader\'s theme is Harbor Night', (await now()).ground === rgb(NIGHT.colors.canvas), await now());
slk.themes = { ...ANSWER, themes: ANSWER.themes.filter((t) => t.id !== 'harbor-night'), skipped: [] };
await load();
let r = await now();
check('a file taken away: the page shows Default, light here, with no colour of its own', r.theme === 'light' && r.inline === 0 && r.ground !== rgb(NIGHT.colors.canvas), r);
slk.themes = ANSWER;
await js(`(dispatchEvent(new Event('focus')), 0)`);
await settle();
r = await now();
check('... and back in its folder, it shows again when the page gets the focus', r.ground === rgb(NIGHT.colors.canvas), r);
await take('default');

// ---------- a name is text ----------
slk.themes = { ...ANSWER, skipped: [], themes: [{ id: 'marked-up', name: '<img src=x id=injected> Marked', appearance: 'dark', vars: { '--ground': '#202020' }, origin: 'slk', path: '/home/reader/.config/slk/page-themes/marked-up.json' }] };
await load();
await key(',');
const named = await js(`(() => { const c = document.querySelector('.st-cell[data-theme="marked-up"]'); return { name: c?.querySelector('.st-nm').textContent, title: c?.querySelector('.st-tile').title, label: c?.getAttribute('aria-label'), injected: !!document.getElementById('injected') }; })()`);
check('a name with markup shows as its text on its tile, and makes no element', named.name === '<img src=x id=injected> Marked' && named.title === named.name && named.label === named.name && !named.injected, named);
await key('Escape');

// ---------- many files skipped ----------
// Settings names three and counts the rest, so opening it stays quick;
// "Show N more that do not load" then draws them all. (slk itself answers with 33 lines
// at most: this is a server that does not.)
slk.themes = { ...ANSWER, themes: [], skipped: Array.from({ length: 2000 }, (_, i) => ({ file: `${'a-long-theme-file-name-'.repeat(4)}${i}.json`, why: 'Its JSON does not parse.', origin: 'slk', path: `/home/reader/.config/slk/page-themes/${'a-long-theme-file-name-'.repeat(4)}${i}.json` })) };
await load();
await key(',');
const many = await js(`({ lines: document.querySelectorAll('.st-broken').length, more: document.querySelector('.st-more')?.textContent || '' })`);
check('2,000 files skipped: Settings names three and counts the rest', many.lines === 3 && many.more === 'Show 1997 more that do not load', many);
// Up from the sheet's last row to the fold, whichever rows lie under it.
await key('G');
for (let i = 0; i < 12 && (await js("document.querySelector('.st-panel .at')?.dataset.stop || ''")) !== 'more'; i++) await key('k');
const before = Date.now();
await key('Enter');
const all = await js(`({ lines: document.querySelectorAll('.st-broken').length, at: document.querySelector('.st-panel .at')?.getAttribute('aria-label') || '' })`);
// 0.4 s of the page's time on a machine busy with sixteen checks; the
// bound is for a page that stalls, not for one that is slow.
check('... and "Show 1997 more that do not load" draws them all without a stall (under 3 s), the cursor on the first of them', all.lines === 2000 && all.at.endsWith('3.json') && Date.now() - before < 3000, [all, Date.now() - before]);
await key('Escape');

const errs = tab.scriptErrors();
check('no script errors', errs.length === 0, errs);
done();
// page-test: areas=look
