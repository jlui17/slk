// Settings in each of its states (settings.js), as it shows in light and
// in dark at 1440 and at 760 px wide: the panel inside the window with
// its head and Close in view, nothing in it wider than it, three themes
// across, the cursor's stop in view with a ring or a bar that reads at 3:1 or
// more, every text at 4.5:1 or more, what the state says in view and
// whole, and the key line holding what the cursor's stop does and Esc at
// both widths. A custom theme's picture is left out of the measure, and
// so is a state whose page is in a custom theme: those colours are the
// file author's. Each state is a screenshot (PAGE_TEST_SHOTS keeps
// them), named settings-<state>-<appearance>-<width>.png, and a picture
// named light is drawn light: a state that chooses a custom theme
// chooses a light one in the light pass. Every person, theme and file
// is invented.
//
//   tools/page-test.sh settings-states
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stub, browser, check, done, deadlineIn, sleep, esc, fixture, MEASURE } from './lib.mjs';

// Eighty loads of the page, each measured: about 200 s alone, and past
// the usual 480 s with every slot of the machine busy.
deadlineIn(900_000);

const ANSWER = JSON.parse(fs.readFileSync(fixture('themes', 'answer.json'), 'utf8'));
const [NIGHT, PAPER] = ANSWER.themes;
const SAVED = ANSWER.saved;
const SCENE = fixture('scenes');
const own = (t, id, name, more = {}) => ({ ...t, id, name, origin: 'slk', path: `${SAVED}/${id}.json`, ...more });
const LONG = 'Harbor Night With A Very Long Name For Its Tile!!'; // 48 characters
const SEVEN = [NIGHT, own(PAPER, 'long-name', LONG), { ...PAPER, origin: 'folder', path: '/home/reader/themes/paper-light.json' },
  own(NIGHT, 'quay', 'Quay'), own(PAPER, 'rope-walk', 'Rope Walk'), own(NIGHT, 'slipway', 'Slipway'), own(PAPER, 'tide-table', 'Tide Table')];
const FOLDER = '/home/reader/themes';
const UNREAD = '2 more theme files are not read: slk reads the first 32.';
const UNREAD_LINE = '.st-brokens > .st-note'; // the line that says so, under the broken files
const BROKEN = [
  ...ANSWER.skipped,
  { file: 'no-colours.json', why: 'It has no colours: it needs both "canvas" and "accent", or a "colors" field.', origin: 'folder', path: `${FOLDER}/no-colours.json` },
  { file: 'too-big.json', why: 'It is over 616 KB.', origin: 'slk', path: `${SAVED}/too-big.json` },
  { file: 'unnamed.json', why: 'It needs a name of 1 to 48 characters.', origin: 'slk', path: `${SAVED}/unnamed.json` },
  { file: 'zebra.json', why: 'Its JSON does not parse.', origin: 'folder', path: `${FOLDER}/zebra.json` },
  { file: '', why: UNREAD, origin: '', path: '' },
];
// with is slk's themes answer with the reader's other folder named.
const withFiles = (themes, skipped = []) => ({ ...ANSWER, folder: FOLDER, themes, skipped });
const CLASH = 'slk already has a theme from a file named harbor-night.json (Harbor Night). Remove it first, or rename this file.';

// ---------- the stub slk ----------
const state = { outcomes: [], refuse: '' };
const part = (name) => {
  if (name === 'outcomes') return '<div>' + state.outcomes.map(([id, st, why, made]) => `<i data-id="${esc(id)}" data-state="${st}"${made ? ` data-made="${esc(made)}"` : ''}>${esc(why || '')}</i>`).join('') + '</div>';
  if (name === 'pinned') return undefined; // the stub's own day of pinned threads
  const f = path.join(SCENE, 'thread', `${name}.html`);
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
};
const slk = await stub({
  part,
  parts: ['head', 'thread', 'box', 'outcomes', 'list', 'channel-head', 'channel', 'channel-box'],
  action: (b, res) => {
    res.statusCode = 202;
    res.end();
    // slk refuses the file, or the write (ownSettings), with its reason;
    // with none, it saves the file and its answer carries the theme.
    if (b.type === 'add-theme' && !state.refuse) {
      const made = own(NIGHT, b.file.replace(/\.json$/, ''), JSON.parse(b.text).name);
      slk.themes = { ...slk.themes, themes: [...slk.themes.themes, made].sort((x, y) => (x.id < y.id ? -1 : 1)) };
      state.outcomes.push([b.id, 'done', '', JSON.stringify(made)]);
    } else {
      state.outcomes.push([b.id, 'refused', state.refuse]);
    }
    slk.push('outcomes', { by: b.id });
  },
});

const tab = await browser({ width: 1440, height: 900 });
const { cdp, js } = tab;
const key = async (k) => {
  await tab.key(k);
  await sleep(120);
};
const keys = async (...ks) => {
  for (const k of ks) await key(k);
};
const until = async (f, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(25)) if (await f()) return true;
  return false;
};
const toast = () => js(`(() => { const t = document.querySelector('.toast'); return t && !t.hidden ? t.title : ''; })()`);
const at = () => js("document.querySelector('.st-panel .at')?.dataset.stop || ''");
const line = () => js("[...document.getElementById('hints').children].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))");
// textOf is the text of the first element the selector finds that shows.
const textOf = (sel) => js(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => x.getClientRects().length); return e ? e.textContent : ''; })()`);
// to moves the cursor with his keys to the stop named, or to the first
// that fits: Home, then Tab until it is there (Tab goes one stop on in
// reading order, where j and k keep the tile's column). A stop is named by what it is
// (row:<key>, theme:<id>, more, broken:<path>), so a row added to
// Settings moves no walk.
const to = async (stop) => {
  const there = async () => (typeof stop === 'string' ? (await at()) === stop : stop.test(await at()));
  await key('Home');
  for (let i = 0; i < 60 && !(await there()); i++) await key('Tab');
};
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'settings-states-'));
// pick is the reader picking a file in the dialog Add opens.
async function pick(file) {
  await cdp('Page.setInterceptFileChooserDialog', { enabled: true });
  await key('a');
  const { root: doc } = await cdp('DOM.getDocument', { depth: 0 });
  const { nodeId } = await cdp('DOM.querySelector', { nodeId: doc.nodeId, selector: '.st-shade input[type=file]' });
  await cdp('DOM.setFileInputFiles', { nodeId, files: [file] });
  await cdp('Page.setInterceptFileChooserDialog', { enabled: false });
}

// ---------- the states ----------

// Each state: what slk holds (themes, settings, rows), then the keys that
// reach it from Settings as it opens, and what must show once there.
// settings may be a function of the pass's appearance; see names what
// the state says, which must be whole and in view; end says the cursor is on the sheet's last
// row, where the sheet must be at its true end; keys the hints the
// key line must hold at both widths, what the cursor's stop does and
// Esc; system: 'other' sets the system to the other appearance, for a
// state whose Mode says the pass's.
const none = { ...ANSWER, themes: [], skipped: [] };
const ownTheme = (a) => (a === 'light' ? 'long-name' : 'harbor-night'); // a theme slk saved, of the pass's appearance
const states = [
  {
    name: 'chosen', what: 'the cursor on the chosen theme, no custom themes',
    themes: none, settings: { 'page.theme': 'ocean' }, keys: ['r Reset', 'Esc Close'],
    reach: async () => {},
    there: async () => (await at()) === 'theme:ocean' && (await js("document.querySelector('.st-none')?.textContent")) === 'No custom themes yet.',
  },
  {
    name: 'mode-over-system', what: 'the Mode set against the system, with a palette: every picture in the one appearance',
    themes: none, settings: (a) => ({ 'page.mode': a, 'page.theme': 'ocean' }), system: 'other', keys: (a) => [a === 'light' ? '↵ Change to Dark' : '↵ Change to System', 'r Reset', 'Esc Close'],
    reach: () => to('row:page.mode'),
    there: async (a) => (await at()) === 'row:page.mode' && (await js('document.documentElement.dataset.theme')) === a && (await js(`[...document.querySelectorAll('.st-tile > .st-pic')].every((p) => p.dataset.shows === ${JSON.stringify(a)})`)),
  },
  {
    name: 'mode-one-appearance', what: 'a theme with one appearance chosen: the Mode says so and its other choices are dimmed',
    themes: withFiles(SEVEN.slice(0, 3)), settings: (a) => ({ 'page.theme': ownTheme(a) }), fileColours: true, keys: ['Esc Close'], see: '.st-row[data-key="page.mode"] .st-why',
    reach: () => to('row:page.mode'),
    there: async (a) => (await textOf('.st-row[data-key="page.mode"] .st-why')) === (a === 'light' ? `${LONG} is always light.` : 'Harbor Night is always dark.') && (await js("document.querySelectorAll('.st-row[data-key=\"page.mode\"] .st-seg button[aria-disabled=\"true\"]').length")) === 2,
  },
  {
    name: 'long-name', what: 'a custom theme with a 48-character name under the cursor, its Remove showing',
    themes: withFiles(SEVEN.slice(0, 3)), keys: ['↵ Choose', 'D Remove', 'Esc Close'],
    reach: () => to('theme:long-name'),
    there: async () => (await at()) === 'theme:long-name' && (await textOf('.st-cell.at .st-remove')) === 'RemoveD',
  },
  {
    name: 'seven-custom', what: 'seven custom themes, one chosen, the cursor on the last',
    themes: withFiles(SEVEN), settings: (a) => ({ 'page.theme': a === 'light' ? 'rope-walk' : 'quay' }), fileColours: true, keys: ['↵ Choose', 'r Reset', 'D Remove', 'Esc Close'],
    reach: () => to('theme:tide-table'),
    there: async () => (await at()) === 'theme:tide-table',
  },
  {
    name: 'folder-theme', what: 'the cursor on a theme from the folder slk only reads: its folder by its path, and no Remove',
    themes: withFiles(SEVEN.slice(0, 3)), keys: ['↵ Choose', 'Esc Close'],
    reach: () => to('theme:paper-light'),
    there: async () => (await at()) === 'theme:paper-light' && (await textOf('.st-cell.at .st-meta')) === `Always light · from ${FOLDER}` && (await js("document.querySelector('.st-cell.at .st-remove')")) === null && !(await line()).some((h) => h.startsWith('D ')),
  },
  {
    name: 'remove-question', what: 'the question before a custom theme is removed, the tile\'s own Remove gone',
    themes: withFiles(SEVEN.slice(0, 3)), keys: ['↵ Remove', 'Esc Keep'], see: '.st-ask',
    reach: async () => {
      await to('theme:harbor-night');
      await key('D');
    },
    there: async () => (await js("!!document.querySelector('.st-ask') && document.querySelector('.st-ask').getClientRects().length > 0 && /^Remove Harbor Night\\?/.test(document.querySelector('.st-ask b').textContent)")) && (await textOf('.st-ask .what')) === 'This deletes its file:' && (await textOf('.st-remove')) === '',
  },
  {
    name: 'remove-chosen', what: 'the question before the chosen theme is removed',
    themes: withFiles(SEVEN.slice(0, 3)), settings: (a) => ({ 'page.theme': ownTheme(a) }), fileColours: true, keys: ['↵ Remove', 'Esc Keep'], see: '.st-ask',
    reach: () => keys('D'),
    there: async () => (await textOf('.st-ask .what')) === 'It is the chosen theme, so the page goes back to Default. This deletes its file:',
  },
  {
    name: 'refused-write', what: 'a write slk refused: the old value back and why under the Theme row',
    themes: none, own: true, refuse: 'slk could not save the setting: its cache is read-only.', keys: ['↵ Choose', 'Esc Close'], see: '.st-row[data-key="page.theme"] .st-refused',
    reach: () => keys('l', 'Enter'),
    there: async () => (await textOf('.st-row[data-key="page.theme"] .st-refused')) === '!slk could not save the setting: its cache is read-only.' && (await js('document.documentElement.dataset.themeId')) === 'default' && !(await toast()),
  },
  {
    name: 'refused-write-far', what: 'a write slk refused from a tile far down a long list: why under the Theme row, scrolled into view, the tile itself out of view',
    themes: withFiles(SEVEN), own: true, refuse: 'slk could not save the setting: its cache is read-only.', keys: ['↵ Choose', 'D Remove', 'Esc Close'], see: '.st-row[data-key="page.theme"] .st-refused', cursorAway: true,
    reach: async () => {
      await to('theme:tide-table');
      await key('Enter');
    },
    there: async () => (await at()) === 'theme:tide-table' && (await textOf('.st-row[data-key="page.theme"] .st-refused')) === '!slk could not save the setting: its cache is read-only.' && (await js('document.documentElement.dataset.themeId')) === 'default' && !(await toast()),
  },
  {
    name: 'refused-add', what: 'a file Add refused, said under the Custom hint',
    themes: withFiles(SEVEN.slice(0, 3)), refuse: CLASH, keys: ['Esc Close'], see: '.st-said',
    reach: async () => {
      const f = path.join(dir, 'harbor-night.json');
      fs.writeFileSync(f, JSON.stringify({ name: 'Harbor Night', appearance: 'dark', colors: {} }));
      await pick(f);
    },
    there: async () => (await textOf('.st-said')) === `!harbor-night.json was not added. ${CLASH}` && (await js("document.querySelector('.st-said')?.previousElementSibling === document.querySelector('.st-grp-help')")),
  },
  {
    name: 'added', what: 'a theme file just added: its tile under the cursor, not chosen',
    themes: withFiles(SEVEN.slice(0, 3)), keys: ['↵ Choose', 'D Remove', 'Esc Close'],
    reach: async () => {
      const f = path.join(dir, 'sea-glass.json');
      fs.writeFileSync(f, JSON.stringify({ name: 'Sea Glass', appearance: 'dark', colors: {} }));
      await pick(f);
    },
    there: async () => (await at()) === 'theme:sea-glass' && (await js('document.documentElement.dataset.themeId')) === 'default',
  },
  {
    name: 'broken-file', what: 'broken theme files, the cursor on one slk may remove',
    themes: withFiles([], BROKEN), keys: ['D Remove', 'Esc Close'], see: UNREAD_LINE,
    reach: () => to(`broken:${SAVED}/too-big.json`),
    there: async () => (await at()) === `broken:${SAVED}/too-big.json` && (await js("document.querySelector('.st-broken.at .st-remove') ? getComputedStyle(document.querySelector('.st-broken.at .st-remove')).visibility : ''")) === 'visible' && (await textOf('.st-more')) === 'Show 2 more that do not load' && (await textOf('.st-brokens > .st-note')) === `!${UNREAD}`,
  },
  {
    name: 'broken-not-owned', what: 'the cursor on a broken file from the folder slk only reads: no Remove',
    themes: withFiles([], BROKEN), keys: ['Esc Close'], see: UNREAD_LINE,
    reach: () => to(`broken:${FOLDER}/no-colours.json`),
    there: async () => (await at()) === `broken:${FOLDER}/no-colours.json` && (await js("document.querySelector('.st-broken.at .st-remove')")) === null && !(await line()).some((h) => h.startsWith('D ')),
  },
  {
    name: 'broken-remove-question', what: 'the question before a broken file is removed, as before a theme is',
    themes: withFiles([], BROKEN), keys: ['↵ Remove', 'Esc Keep'], see: '.st-ask', under: true,
    reach: async () => {
      await to(`broken:${SAVED}/too-big.json`);
      await key('D');
    },
    there: async () => (await js("!!document.querySelector('.st-ask') && document.querySelector('.st-ask').getClientRects().length > 0 && /^Remove too-big\\.json\\?/.test(document.querySelector('.st-ask b').textContent)")) && (await textOf('.st-ask .what')) === 'This deletes the file:',
  },
  {
    name: 'broken-fold', what: 'the cursor on "Show 2 more that do not load", the line on the files slk does not read whole under it',
    themes: withFiles([], BROKEN), keys: ['↵ Show', 'Esc Close'], see: UNREAD_LINE,
    reach: () => to('more'),
    there: async () => (await at()) === 'more' && (await textOf('.st-more')) === 'Show 2 more that do not load',
  },
  {
    name: 'broken-all', what: '"Show 2 more that do not load" opened in place, the files slk does not read still said under them',
    themes: withFiles([], BROKEN), keys: ['D Remove', 'Esc Close'], see: UNREAD_LINE,
    reach: async () => {
      await to('more');
      await key('Enter');
    },
    there: async () => (await js("document.querySelectorAll('.st-broken').length === 5 && !document.querySelector('.st-more')")) && (await textOf('.st-brokens > .st-note')) === `!${UNREAD}`,
  },
  {
    name: 'missing-theme', what: 'a saved theme whose file is gone: no tile chosen, Changed beside Reset',
    themes: none, rows: { 'page.theme': { value: 'default', source: 'default', unavailable: 'harbor-night' } }, keys: ['↵ Choose', 'r Reset', 'Esc Close'], see: '.st-row[data-key="page.theme"] .st-gone',
    reach: async () => {},
    there: async () => (await textOf('.st-row[data-key="page.theme"] .st-gone')) === '!harbor-night is not available. Showing Default.' && (await js("document.querySelectorAll('.st-tile[aria-pressed=\"true\"]').length")) === 0 && (await textOf('.st-row[data-key="page.theme"] .st-changed')) === 'Changed' && (await textOf('.st-row[data-key="page.theme"] .st-reset')) === 'Resetr',
  },
  {
    name: 'restart', what: 'a setting slk reads at its start, changed: the restart it waits on',
    themes: none, settings: { 'appearance.timestamp_format': '15:04' }, keys: ['r Reset', 'Esc Close'],
    reach: () => to('row:appearance.timestamp_format'),
    there: async () => (await at()) === 'row:appearance.timestamp_format' && (await textOf('.st-row.at .st-why')) === 'Restart slk to show 24-hour.',
  },
  {
    name: 'config', what: 'values from config.toml, one Settings has no choice for',
    themes: none, rows: { 'appearance.timestamp_format': { value: '15:04:05', source: 'config', started: '15:04:05', words: '24-hour clock with seconds' }, 'sidebar.sort_dms_by_recency': { value: 'false', source: 'config' } }, keys: ['↵ Change', 'Esc Close'],
    reach: () => to('row:sidebar.sort_dms_by_recency'),
    there: async () => (await at()) === 'row:sidebar.sort_dms_by_recency' && (await textOf('.st-row.at .st-why')) === 'Set in config.toml. A choice here replaces it.' && (await textOf('.st-row[data-key="appearance.timestamp_format"] .st-why')) === 'Set in config.toml: 24-hour clock with seconds. A choice here replaces it.',
  },
  {
    // The slk look's own stylesheet is one palette, dark: with Default
    // the page is dark in both passes (draws), and the rows say so.
    name: 'look-changed', what: 'the Look changed to slk, with Default: the page in that look\'s one palette, the Mode saying why it does nothing and its other choices dimmed, Default\'s tile "Always dark" in that palette',
    themes: none, settings: { 'page.look': 'slk' }, keys: ['↵ Change', 'r Reset', 'Esc Close'], draws: 'dark',
    reach: () => to('row:page.look'),
    there: async () => (await at()) === 'row:page.look' && (await js('document.documentElement.dataset.look')) === 'slk' && (await textOf('.st-row[data-key="page.look"] .st-changed')) === 'Changed' && (await textOf('.st-row[data-key="page.look"] .st-reset')) === 'Resetr'
      && (await textOf('.st-row[data-key="page.mode"] .st-why')) === 'Default is always dark in the slk look.' && (await js("document.querySelectorAll('.st-row[data-key=\"page.mode\"] .st-seg button[aria-disabled=\"true\"]').length")) === 2
      && (await textOf('.st-cell[data-theme="default"] .st-meta')) === 'Always dark'
      // The picture is the page's own palette, not the t3 look's.
      && (await js("(() => { const p = document.querySelector('.st-cell[data-theme=\"default\"] .st-tile > .st-pic'); return p.dataset.shows === 'dark' && getComputedStyle(p).backgroundColor === getComputedStyle(document.body).backgroundColor; })()")),
  },
  {
    // A theme's colours go on the page in either look, and one with two
    // palettes follows the Mode there too.
    name: 'look-slk-theme', what: 'the slk look with Ocean chosen: the page in Ocean\'s palette of the pass, the Mode with every choice, only Default\'s tile "Always dark"',
    themes: none, settings: { 'page.look': 'slk', 'page.theme': 'ocean' }, keys: ['r Reset', 'Esc Close'],
    reach: async () => {},
    there: async (a) => (await at()) === 'theme:ocean' && (await js('document.documentElement.dataset.look')) === 'slk'
      && (await js("getComputedStyle(document.documentElement).getPropertyValue('--ground').trim()")) === ANSWER.builtin.find((t) => t.id === 'ocean')[a]['--ground']
      && !(await textOf('.st-row[data-key="page.mode"] .st-why')) && (await js("document.querySelectorAll('.st-row[data-key=\"page.mode\"] .st-seg button[aria-disabled=\"true\"]').length")) === 0
      && (await js("[...document.querySelectorAll('.st-cell .st-meta')].map((m) => m.closest('.st-cell').dataset.theme + ': ' + m.textContent).join()")) === 'default: Always dark',
  },
  {
    name: 'sheet-end', what: 'the cursor on the sheet\'s last stop: the row of Folded messages that opens all rules, with no rule yet',
    themes: none, keys: ['↵ All rules', 'Esc Close'], end: true,
    reach: () => to('fold:all'),
    there: async () => (await at()) === 'fold:all' && (await textOf('.st-fold-count')) === 'No rules yet' && (await textOf('.st-allrules')) === 'All rules…',
  },
  {
    name: 'changed', what: 'a changed row under the cursor, with Changed and Reset and its key',
    themes: none, settings: { 'sidebar.sort_dms_by_recency': 'false' }, keys: ['↵ Change', 'r Reset', 'Esc Close'],
    reach: () => to('row:sidebar.sort_dms_by_recency'),
    there: async () => (await textOf('.st-row.at .st-changed')) === 'Changed' && (await textOf('.st-row.at .st-reset')) === 'Resetr',
  },
];

// shown is what the checks read off the panel.
const shown = () => js(`(() => {
  const p = document.querySelector('.st-panel');
  if (!p || p.parentElement.hidden) return null;
  const r = p.getBoundingClientRect();
  // rgba is a colour as the browser paints it; around is what lies
  // around el: the fills of the boxes it is in, one over the other.
  const paint = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const rgba = (c) => { paint.clearRect(0, 0, 1, 1); paint.fillStyle = c; paint.fillRect(0, 0, 1, 1); const d = paint.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const around = (el) => {
    const chain = [];
    for (let a = el.parentElement; a; a = a.parentElement) chain.unshift(a);
    let bg = [255, 255, 255];
    for (const a of chain) { const c = rgba(getComputedStyle(a).backgroundColor); bg = bg.map((v, i) => c[i] * c[3] + v * (1 - c[3])); }
    return bg;
  };
  // mark is what shows the cursor's stop: a row's bar in the colour of
  // the page's mark, painted on the row over its fill (haskeys.css), or a
  // tile's ring. Each as [kind, px, its colour, what it stands on].
  const mark = (el) => {
    const cs = getComputedStyle(el);
    const bar = cs.backgroundImage.match(/^linear-gradient\\(((?:rgba?|color|oklch|oklab|lch|lab|hsla?)\\([^)]*\\)), /);
    if (!bar) return [cs.outlineStyle === 'solid' ? 'ring' : 'none', parseFloat(cs.outlineWidth), rgba(cs.outlineColor).slice(0, 3), around(el)];
    const fill = rgba(cs.backgroundColor);
    return ['bar', parseFloat(cs.backgroundSize), rgba(bar[1]).slice(0, 3), around(el).map((v, i) => fill[i] * fill[3] + v * (1 - fill[3]))];
  };
  const inPanel = (e) => { const x = e.getBoundingClientRect(); return x.left >= r.left - 0.5 && x.right <= r.right + 0.5; };
  const body = p.querySelector('.st-body');
  const cur = p.querySelector('.at');
  const c = cur?.getBoundingClientRect();
  const b = body.getBoundingClientRect();
  const close = p.querySelector('.st-close').getBoundingClientRect();
  const grids = [...p.querySelectorAll('.st-tiles')].map((g) => { const cells = [...g.children].filter((x) => x.classList.contains('st-cell')); const top = cells[0]?.getBoundingClientRect().top; return { n: cells.length, across: cells.filter((x) => x.getBoundingClientRect().top === top).length, uneven: cells.filter((x) => cells.some((y) => y.getBoundingClientRect().top === x.getBoundingClientRect().top && Math.round(y.getBoundingClientRect().height) !== Math.round(x.getBoundingClientRect().height))).map((x) => x.dataset.theme) }; });
  return {
    inWindow: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight,
    wide: [...p.querySelectorAll('*')].filter((e) => e.getClientRects().length && !inPanel(e)).map((e) => e.className).slice(0, 4),
    sideways: body.scrollWidth > body.clientWidth,
    close: close.width > 0 && close.top >= r.top && close.bottom <= r.bottom && document.elementFromPoint(close.left + close.width / 2, close.top + close.height / 2)?.closest('.st-close') !== null,
    cursor: c ? c.top >= b.top - 0.5 && c.bottom <= b.bottom + 0.5 : false,
    mark: cur ? mark(cur) : null,
    fill: cur ? (() => { const f = rgba(getComputedStyle(cur).backgroundColor); return around(cur).map((v, i) => f[i] * f[3] + v * (1 - f[3])); })() : null,
    grids,
    // end is the sheet's end: whether the list is scrolled to it, and
    // the room under the last card beside the room at its side.
    end: (() => { const card = [...p.querySelectorAll('.st-card')].at(-1)?.getBoundingClientRect(); return card ? { atEnd: body.scrollTop + body.clientHeight >= body.scrollHeight - 1, under: b.bottom - card.bottom, beside: card.left - b.left } : null; })(),
  };
})()`);
// seen says whether what the selector finds is whole inside the part of
// the list that shows, and inside the panel.
const seen = (sel) => js(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => x.getClientRects().length), b = document.querySelector('.st-body').getBoundingClientRect(); if (!e) return false; const r = e.getBoundingClientRect(); return r.top >= b.top - 0.5 && r.bottom <= b.bottom + 0.5 && r.left >= b.left - 0.5 && r.right <= b.right + 0.5 && e.scrollWidth <= e.clientWidth + 1; })()`);
const lum = (c) => {
  const [r, g, b] = c.map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

const lowest = [];
// SETTINGS_STATES names the states to run, with commas between, where
// only some changed: all of them without it.
const only = (process.env.SETTINGS_STATES || '').split(',').filter(Boolean);
const unknown = only.filter((n) => !states.some((S) => S.name === n));
if (unknown.length) throw new Error(`SETTINGS_STATES names no state: ${unknown.join(', ')}`);
for (const appearance of ['light', 'dark']) {
  for (const width of [1440, 760]) {
    await tab.size(width, 900);
    for (const S of states.filter((x) => !only.length || only.includes(x.name))) {
      const name = `${S.name}, ${appearance}, ${width} px`;
      const system = S.system === 'other' ? (appearance === 'light' ? 'dark' : 'light') : appearance;
      await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: system }] });
      slk.themes = S.themes;
      slk.settings = { ...(typeof S.settings === 'function' ? S.settings(appearance) : S.settings || {}) };
      slk.settingRows = S.rows || {};
      slk.ownSettings = !!S.own;
      state.refuse = S.refuse || '';
      await tab.open(slk.url);
      // slk's first answer to the page's read of its settings.
      await until(() => js("slk.settings.value('page.look') !== undefined"), 10000);
      await tab.endHold();
      await tab.mouse(5, 5); // the pointer rests on no tile
      await key(',');
      const opened = await until(shown);
      await S.reach();
      const there = opened && (await until(() => S.there(appearance)));
      const held = await tab.banner();
      check(`${name}: ${S.what}`, there && !held, { opened, there, held, at: await at() });
      if (!there) {
        await tab.shot(`settings-${S.name}-${appearance}-${width}-FAILED.png`);
        continue;
      }
      const s = await shown();
      check(`${name}: the panel is inside the window, its Close in view, nothing in it wider than it`, s.inWindow && s.close && !s.wide.length && !s.sideways, s);
      check(`${name}: the themes stand three across, every tile of a row as tall as the others in it`, s.grids.every((g) => g.across === Math.min(3, g.n) && !g.uneven.length), s.grids);
      const [kind, px, colour, on] = s.mark || [];
      const edge = (kind === 'ring' && px >= 2) || (kind === 'bar' && px === 3) ? ratio(colour, on) : 0;
      // What a refusal scrolled to may leave the cursor's tile out of
      // view (cursorAway): the reason is what he reads then.
      if (S.cursorAway) check(`${name}: the cursor's tile, far down the list, is out of view while the reason shows, and keeps its ring (${kind} ${Math.round(edge * 100) / 100})`, !s.cursor && edge >= 3, [s.cursor, s.mark]);
      // A row under the question (under) keeps its fill and gives the bar
      // up, as a row of any part does while the keys are another's.
      else if (S.under) check(`${name}: the file the question is about is in view, with its row's fill and no bar while the keys are the question's`, s.cursor && kind === 'none' && ratio(s.fill, s.mark[3]) > 1, [s.cursor, s.mark, s.fill]);
      else check(`${name}: the cursor's stop is in view, a tile with a ring and a row with the page's bar, at 3:1 or more on what it stands on (${kind} ${Math.round(edge * 100) / 100})`, s.cursor && edge >= 3, s.mark);
      check(`${name}: the page is drawn ${S.draws || appearance}${S.draws ? ' in both passes, the one palette it has' : ''}`, (await js('document.documentElement.dataset.theme')) === (S.draws || appearance), await js('document.documentElement.dataset.theme'));
      // The sidebar's Settings row says Settings is open from the act
      // that opened it, and has no fill of its own behind the panel.
      const way = await js("(() => { const w = document.querySelector('.pn-settings'); return w && w.getClientRects().length ? [w.getAttribute('aria-expanded'), getComputedStyle(w).backgroundColor] : null; })()");
      if (way) check(`${name}: the sidebar's Settings row says Settings is open, and has no fill behind the panel`, way[0] === 'true' && /^rgba\(\d+, \d+, \d+, 0\)$|^transparent$/.test(way[1]), way);
      if (S.see) check(`${name}: what it says is whole and in view (${S.see})`, await seen(S.see), S.see);
      if (S.end) check(`${name}: the sheet is at its true end, the last card as far above the sheet's bottom edge as it stands from its sides`, s.end.atEnd && s.end.under >= 19.5 && Math.abs(s.end.under - s.end.beside) <= 1.5, s.end);
      const hints = await line();
      const want = typeof S.keys === 'function' ? S.keys(appearance) : S.keys;
      check(`${name}: the key line holds what the cursor's stop does and ends with Esc (${want.join(', ')}), and names Enter by no bare value`, want.every((k) => hints.includes(k)) && /^Esc /.test(hints.at(-1) || '') && !hints.some((h) => /^↵ (System|Light|Dark|T3|slk|12-hour|24-hour|Recent first|A to Z)$/.test(h)), hints);
      // The line reads as every part's does: the part's name, which the
      // page shows from 900 px up (haskeys.css), then Move, then the
      // rest. Short of room Move goes first, so where it shows it is the
      // first hint, and where it does not the line is full without it.
      const part = await js("(() => { const e = document.querySelector('.keyline .keys-part'); return e && e.getClientRects().length ? e.textContent : ''; })()");
      const asks = want.includes('Esc Keep');
      const moveAt = hints.findIndex((h) => / Move$/.test(h));
      check(`${name}: the key line starts with the part's name at 1440 px, and Move is the first hint wherever it shows`, part === (width >= 900 ? (asks ? 'Question' : 'Settings') : '') && (asks ? moveAt === -1 : width >= 900 ? moveAt === 0 : moveAt <= 0), { part, hints });
      // A custom theme's picture is in its file's colours, not the page's.
      await js("for (const p of document.querySelectorAll('.st-cell[data-theme]')) if (!slk.themes.builtin().some((t) => t.id === p.dataset.theme)) p.querySelector('.st-pic').style.visibility = 'hidden'");
      // A dimmed choice does nothing (the Mode's under a theme of one
      // appearance) and is dim to say so: it is not measured.
      const dim = await js("(() => { const d = [...document.querySelectorAll('.st-seg button[aria-disabled=\"true\"]')]; for (const b of d) b.style.visibility = 'hidden'; return d.length; })()");
      const m = await js(MEASURE);
      await js("for (const p of document.querySelectorAll('.st-pic, .st-seg button')) p.style.visibility = ''");
      // A state whose page is in a theme file's colours is not measured.
      if (!S.fileColours) {
        const low = m.reduce((a, x) => (!a || x.ratio < a.ratio ? x : a), null);
        lowest.push({ state: S.name, appearance, width, measured: m.length, lowest: low });
        check(`${name}: every text is 4.5:1 or more (lowest ${low?.ratio}, of ${m.length}${dim ? `; ${dim} dimmed choices that do nothing are not measured` : ''})`, m.length > 20 && m.every((x) => x.ratio >= 4.5), m.filter((x) => !(x.ratio >= 4.5)).slice(0, 6));
      }
      await tab.shot(`settings-${S.name}-${appearance}-${width}.png`);
    }
  }
}
console.log(`CONTRAST settings states: lowest ${Math.min(...lowest.map((x) => x.lowest?.ratio ?? 0))} over ${lowest.length} shots`);
check('the page raised no script error', !tab.scriptErrors().length, tab.scriptErrors().slice(0, 5));

done();
