// Settings (settings.js; docs/fork.md, "Settings"): `,` and the pinned
// sidebar's Settings row open one panel; the Mode's row and the theme
// picker's tiles, their keys and their key line; a choice shows at once
// and is written to slk; every value that is not the default says why
// (Changed with Reset, Set in config.toml, a restart due, a saved value
// that is gone); Add and Remove of a theme file, a refused Add, a broken
// file, "Show N more that do not load"; a write slk refuses puts the old value back and
// says why under its row; a write slk never answers settles when slk
// starts again; another slk's change shows when the page gets the focus;
// the look and theme the page once kept in cookies are carried over; and
// Ctrl+Y, the old key for the next theme, does nothing. The stub keeps
// the settings as slk does (lib.mjs) and plays slk's part for a theme
// file: every person and file is invented.
//
//   tools/page-test.sh settings
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { stub, browser, check, done, sleep, esc, fixture, confirmed, confirms } from './lib.mjs';

const ANSWER = JSON.parse(fs.readFileSync(fixture('themes', 'answer.json'), 'utf8'));
const [NIGHT, PAPER] = ANSWER.themes;
const SAVED = ANSWER.saved;
const SCENE = fixture('scenes');
const own = (t, id, name, more = {}) => ({ ...t, id, name, origin: 'slk', path: `${SAVED}/${id}.json`, ...more });

// ---------- the stub slk ----------
const state = { outcomes: [], addWhy: '', refuseSet: '', silent: false };
const part = (name) => {
  if (name === 'outcomes') return '<div>' + state.outcomes.map(([id, st, why, made]) => `<i data-id="${esc(id)}" data-state="${st}"${made ? ` data-made="${esc(made)}"` : ''}>${esc(why || '')}</i>`).join('') + '</div>';
  if (name === 'pinned') return undefined; // the stub's own day of pinned threads
  const f = path.join(SCENE, 'thread', `${name}.html`);
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
};
const settle = (id, st, why, made) => {
  state.outcomes.push([id, st, why, made]);
  slk.push('outcomes', { by: id });
};
const slk = await stub({
  part,
  parts: ['head', 'thread', 'box', 'outcomes', 'list', 'channel-head', 'channel', 'channel-box'],
  action: (b, res) => {
    res.statusCode = 202;
    res.end();
    // slk's part for a theme file (pagethemes.go, AddTheme and
    // RemoveTheme): the file's theme joins the list, or slk says why not.
    if (b.type === 'add-theme') {
      if (state.addWhy) return settle(b.id, 'refused', state.addWhy);
      const id = b.file.replace(/\.json$/, '');
      const t = JSON.parse(b.text);
      const made = own(NIGHT, id, t.name);
      slk.themes = { ...slk.themes, themes: [...slk.themes.themes, made].sort((x, y) => (x.id < y.id ? -1 : 1)) };
      // The outcome carries the theme (threadpage_settings_fork.go).
      return settle(b.id, 'done', '', JSON.stringify(made));
    }
    if (b.type === 'remove-theme') {
      const id = b.file.replace(/\.json$/, '');
      slk.themes = { ...slk.themes, themes: slk.themes.themes.filter((t) => t.id !== id), skipped: slk.themes.skipped.filter((k) => k.file !== b.file) };
      if (slk.settings['page.theme'] === id) delete slk.settings['page.theme'];
      // The outcome carries the theme setting's row as it is now.
      return settle(b.id, 'done', '', JSON.stringify(slk.settingsNow().settings.find((x) => x.key === 'page.theme')));
    }
    // A setting's write the check answers itself (ownSettings): slk
    // refuses it, or takes it and never says how it went (silent).
    if ((b.type === 'set-setting' || b.type === 'reset-setting') && !state.silent) return settle(b.id, 'refused', state.refuseSet);
  },
});
const posts = (type) => slk.posts.filter((p) => p.type === type);

const tab = await browser({ width: 1440, height: 900 });
const { cdp, js } = tab;
const wait = () => sleep(250);
const key = async (k, o) => {
  await tab.key(k, o);
  await wait();
};
const until = async (f, ms = 2000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(25)) if (await f()) return true;
  return false;
};
// toRow moves the cursor to a setting's row with his keys: G, then k
// until the row of that key has it. A row is named by its key, so a
// setting added to the list moves no walk.
const toRow = async (k) => {
  await key('G');
  for (let i = 0; i < 60 && (await st()).at !== `row:${k}`; i++) await key('k');
};
async function load() {
  await tab.open(slk.url);
  // slk's first answer to the page's read of its settings.
  await until(() => js("slk.settings.value('page.look') !== undefined"), 10000);
  await tab.endHold();
}
const system = (theme) => cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
const root = () => js(`({ look: document.documentElement.dataset.look, theme: document.documentElement.dataset.theme, id: document.documentElement.dataset.themeId, mode: document.documentElement.dataset.themeMode, ground: getComputedStyle(document.documentElement).getPropertyValue('--ground').trim() })`);
const toast = () => js(`(() => { const t = document.querySelector('.toast'); return t && !t.hidden ? t.title : ''; })()`);
const line = () => js("[...document.getElementById('hints').children].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))");
// st is Settings as it shows: null while closed. Its rows are the
// settings' own: the row of Folded messages is no setting and has no key.
const st = () => js(`(() => {
  const p = document.querySelector('.st-panel');
  if (!p || p.parentElement.hidden) return null;
  const shown = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility === 'visible';
  const text = (e) => (shown(e) ? e.textContent : '');
  const cells = (g) => [...(g?.querySelectorAll('.st-cell') || [])].map((c) => c.dataset.theme);
  const grids = [...p.querySelectorAll('.st-tiles')];
  const grp = [...p.querySelectorAll('.st-grp')].map((g) => g.firstChild.textContent);
  return {
    title: p.querySelector('.st-title').textContent,
    at: p.querySelector('.at')?.dataset.stop ?? null,
    chosen: [...p.querySelectorAll('.st-tile[aria-pressed="true"]')].map((b) => b.parentElement.dataset.theme),
    sections: [...p.querySelectorAll('.st-sec')].map((s) => [s.querySelector('.st-h').textContent, [...s.querySelectorAll('.st-row[data-key]')].map((r) => r.dataset.key)]),
    rows: Object.fromEntries([...p.querySelectorAll('.st-row[data-key]')].map((r) => [r.dataset.key, {
      changed: shown(r.querySelector('.st-changed')), reset: text(r.querySelector('.st-reset')),
      why: text(r.querySelector('.st-why')), gone: text(r.querySelector('.st-gone')), refused: text(r.querySelector('.st-refused')),
      value: r.querySelector('.st-seg button[aria-pressed="true"]')?.textContent ?? null,
      inert: [...r.querySelectorAll('.st-seg button[aria-disabled="true"]')].map((b) => b.textContent),
    }])),
    groups: grp, builtin: cells(grids[0]), custom: cells(grids[1]),
    shows: Object.fromEntries([...p.querySelectorAll('.st-cell')].map((c) => [c.dataset.theme, c.querySelector('.st-tile > .st-pic').dataset.shows])),
    none: p.querySelector('.st-picker .st-none')?.textContent || '',
    help: p.querySelector('.st-grp-help')?.textContent || '',
    broken: [...p.querySelectorAll('.st-broken')].map((b) => b.querySelector('.txt').textContent),
    unread: [...p.querySelectorAll('.st-brokens > .st-note')].map((n) => n.textContent),
    more: p.querySelector('.st-more')?.textContent || '',
    said: text(p.querySelector('.st-said')),
    failed: text(p.querySelector('.st-failed')),
    ask: shown(p.querySelector('.st-ask')) ? p.querySelector('.st-ask .txt').textContent.replace(/\\s+/g, ' ').trim() : '',
    remove: [...p.querySelectorAll('.st-remove')].filter(shown).map((b) => [b.closest('[data-stop]').dataset.stop, b.textContent]),
  };
})()`);
// inView says whether the element is whole inside the part of Settings'
// list that shows, and no wider than it.
const inView = (sel) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}), b = document.querySelector('.st-body').getBoundingClientRect(); if (!e || !e.getClientRects().length) return false; const r = e.getBoundingClientRect(); return r.top >= b.top - 0.5 && r.bottom <= b.bottom + 0.5 && r.left >= b.left && r.right <= b.right; })()`);
const tileOf = (id) => js(`(() => { const c = document.querySelector('.st-cell[data-theme=${JSON.stringify(id)}]'); if (!c) return null; const r = c.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, name: c.querySelector('.st-nm').textContent, meta: c.querySelector('.st-meta')?.textContent ?? null, chosen: c.querySelector('.st-chosen').getClientRects().length > 0 }; })()`);
// pick is the reader picking a file in the dialog Add opens.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'settings-check-'));
const themeFile = (name, text) => {
  const f = path.join(dir, name);
  fs.writeFileSync(f, text);
  return f;
};
async function pick(open, file) {
  await cdp('Page.setInterceptFileChooserDialog', { enabled: true });
  await open();
  const { root: doc } = await cdp('DOM.getDocument', { depth: 0 });
  const { nodeId } = await cdp('DOM.querySelector', { nodeId: doc.nodeId, selector: '.st-shade input[type=file]' });
  await cdp('DOM.setFileInputFiles', { nodeId, files: [file] });
  await cdp('Page.setInterceptFileChooserDialog', { enabled: false });
  await wait();
}

await system('light');
await load();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------- the ways in, and what it shows ----------
check('the page opens with Settings closed, in the mode, look and theme slk wrote on its root', (await st()) === null && (await root()).id === 'default' && (await root()).mode === 'system', [await st(), await root()]);
const way = await js(`(() => { const b = document.querySelector('#pinned .pn-settings'); if (!b) return null; const r = b.getBoundingClientRect(); const p = document.getElementById('pinned').getBoundingClientRect(); const foot = document.querySelector('#pinned .pn-foot')?.getBoundingClientRect(); return { text: b.textContent.replace(/\\s+/g, ' ').trim(), last: b === b.parentElement.lastElementChild, inside: r.left >= p.left && r.right <= p.right && r.bottom <= p.bottom + 0.5, underFoot: !foot || r.top >= foot.bottom - 0.5, stop: b.matches('.pn-stop') }; })()`);
if ((await root()).look === 't3') {
  check('the pinned sidebar ends with a Settings row that names its key, inside the sidebar', way?.text === 'Settings,' && way.last && way.inside && way.underFoot && !way.stop, way);
  await tab.click('#pinned .pn-settings');
  await wait();
  check('a click on it opens Settings', (await st())?.title === 'Settings', await st());
  await key('Escape');
  check('Esc closes it', (await st()) === null, await st());
}
await key(',');
let s = await st();
check('the comma key opens Settings', s?.title === 'Settings', s);
// Every setting slk lists (the fixture's answer, lib.mjs), under its
// section, in slk's order.
const listed = [];
for (const x of slk.settingList) {
  let sec = listed.find(([name]) => name === x.section);
  if (!sec) listed.push((sec = [x.section, []]));
  sec[1].push(x.key);
}
// Under the settings stands the section of Folded messages: its rules
// are no setting, and its one stop is the row that opens all rules
// (foldall.mjs holds it), the last of the sheet.
const lastRow = 'fold:all';
check('its sections and their rows are the settings slk lists, in its order: Appearance with Mode, Theme and Look first; then Folded messages, which holds no setting',
  same(s.sections, [...listed, ['Folded messages', []]]) && same(listed[0], ['Appearance', ['page.mode', 'page.theme', 'page.look']]), s.sections);
check('the theme picker lists Built-in (Default, then the five palettes; no tile for a mode) over Custom, with none of his own yet',
  same(s.groups, ['Built-in', 'Custom']) && same(s.builtin, ['default', 't3-chat', 'grove', 'ocean', 'ember', 'iris']) && s.none === 'No custom themes yet.', [s.groups, s.builtin, s.none]);
check('under Custom one line says what Add takes and names the folder slk saves it in', s.help === `Add takes one .json theme file. slk saves it in ${SAVED}.`, s.help);
// Run in the slk look (PAGE_TEST_LOOK=slk), Default has one palette,
// dark: the Mode's row says so, Default's tile has a second line, and
// the rows on the Mode under Default are the t3 look's.
const slkLook = process.env.PAGE_TEST_LOOK === 'slk';
check(`the cursor starts on the chosen theme, Default, and nothing says Changed${slkLook ? '; the Mode says Default is always dark in the slk look' : ''}`, s.at === 'theme:default' && same(s.chosen, ['default'])
  && Object.entries(s.rows).every(([k, r]) => !r.changed && !r.reset && r.why === (slkLook && k === 'page.mode' ? 'Default is always dark in the slk look.' : '') && !r.gone && !r.refused), s);
check('on the chosen tile the key line shows the keys that work there, Move first as in every part\'s line and Esc last as in every layer\'s; no Choose, Reset or Remove', same(await line(), ['hjkl Move', 'a Add theme', 'Esc Close']), await line());
check(`a built-in theme has a light and a dark palette: no second line on its tile, and under the Mode System its picture shows both${slkLook ? ' (but Default, "Always dark" in the slk look)' : ''}`,
  (await tileOf('default')).meta === (slkLook ? 'Always dark' : null) && (await tileOf('ocean')).meta === null && Object.entries(s.shows).every(([id, x]) => x === (slkLook && id === 'default' ? 'dark' : 'both')), [await tileOf('default'), await tileOf('ocean'), s.shows]);
const cut = await js(`(() => { const pic = document.querySelector('.st-cell[data-theme="ocean"] .st-pic.split').getBoundingClientRect(); const mid = pic.top + pic.height / 2; return [...document.querySelectorAll('.st-cell[data-theme="ocean"] .st-pic.split > .st-pic:first-child :is(.st-pic-main > span, .st-pic-side > i)')].map((e) => e.getBoundingClientRect()).filter((r) => r.top < mid - 0.5 && r.bottom > mid + 0.5).length; })()`);
check('... and the line between its light half and its dark half cuts no word and no bar of the picture', cut === 0, cut);
const geo = await js(`(() => { const p = document.querySelector('.st-panel'), h = p.querySelector('.st-head'), b = p.querySelector('.st-body'), c = p.querySelector('.st-close').getBoundingClientRect(); const cells = [...p.querySelectorAll('.st-tiles')[0].children].map((x) => x.getBoundingClientRect()); return { panel: p.getBoundingClientRect().height, win: innerHeight, scrolls: b.scrollHeight > b.clientHeight, head: h.getBoundingClientRect().top, close: c.top >= 0 && c.bottom <= innerHeight, perRow: cells.filter((x) => Math.abs(x.top - cells[0].top) < 1).length, heights: [...new Set(cells.map((x) => Math.round(x.height)))], width: Math.round(cells[0].width) }; })()`);
check(`three tiles across, every tile the same height${slkLook ? ' (the row of Default, which has a second line in the slk look, taller)' : ''}, in a panel shorter than the window whose body scrolls`, geo.perRow === 3 && geo.heights.length === (slkLook ? 2 : 1) && geo.panel < geo.win && geo.scrolls && geo.close, geo);

// ---------- the keys ----------
await key('l');
check('l moves to the next tile', (await st()).at === 'theme:t3-chat', (await st()).at);
check('... where Enter would choose: the key line says so right after Move', same(await line(), ['hjkl Move', '↵ Choose', 'a Add theme', 'Esc Close']), await line());
await key('j');
check('j moves down a row of tiles, in the same column', (await st()).at === 'theme:ember', (await st()).at);
await key('h');
await key('h');
await key('h');
check('h stops at the row\'s first tile', (await st()).at === 'theme:ocean', (await st()).at);
await key('j');
s = await st();
check('j past the last row of tiles reaches the next row, Look', s.at === 'row:page.look', s.at);
check('... where the key line says what Enter does on a control of two values, Change, never the other value bare, and h and l are not offered', same(await line(), ['jk Move', '↵ Change', 'Esc Close']), await line());
await key('G');
check('G goes to the last stop, the row of Folded messages that opens all rules', (await st()).at === lastRow, (await st()).at);
// The two g's come within the 600 ms the page allows between them: the
// second is sent without the wait a key of this file has before it.
await tab.key('g');
await tab.key('g', { unseen: true });
await wait();
check('g g goes to the first row, the Mode', (await st()).at === 'row:page.mode', (await st()).at);
const headTop = geo.head;
await key('G');
const scrolled = await js(`(() => { const p = document.querySelector('.st-panel'); return { top: p.querySelector('.st-body').scrollTop, head: p.querySelector('.st-head').getBoundingClientRect().top, close: p.querySelector('.st-close').getClientRects().length }; })()`);
check('with the body scrolled to its end the head, and Close in it, stays where it was', scrolled.top > 0 && scrolled.head === headTop && scrolled.close === 1, scrolled);
// The sheet's two ends: the cursor on the last row takes the list to its
// true end, the sheet's own padding under the last card, and on the
// first row to its top, the section's heading in view.
const ends = () => js(`(() => { const b = document.querySelector('.st-body'), r = b.getBoundingClientRect(), card = [...b.querySelectorAll('.st-card')].at(-1).getBoundingClientRect(), h = b.querySelector('.st-h').getBoundingClientRect(); return { top: b.scrollTop, atEnd: b.scrollTop + b.clientHeight >= b.scrollHeight - 1, under: r.bottom - card.bottom, beside: card.left - r.left, heading: h.top >= r.top && h.bottom <= r.bottom }; })()`);
let end = await ends();
check('with the cursor on the last row the sheet is at its true end: the last card stands as far above the sheet\'s bottom edge as from its sides', end.atEnd && end.under >= 19.5 && Math.abs(end.under - end.beside) <= 1.5, end);
await key('Home');
end = await ends();
check('... and on the first row at its top, the first section\'s heading in view', end.top === 0 && end.heading, end);

// ---------- the Mode ----------
s = await st();
let r = await root();
if (slkLook) {
  await key('Enter');
  await wait();
  check('in the slk look the Mode does nothing under Default: its other choices are dimmed, the key line offers no change, and Enter on its row writes nothing', same(s.rows['page.mode'].inert, ['Light', 'Dark']) && same(await line(), ['jk Move', 'Esc Close']) && !posts('set-setting').length && (await root()).theme === 'dark', [s.rows['page.mode'], await line(), posts('set-setting')]);
} else {
  check('the Mode is System, and Enter on its row, a control of three values, says which it changes to', s.rows['page.mode'].value === 'System' && same(await line(), ['jk Move', '↵ Change to Light', 'Esc Close']), [s.rows['page.mode'], await line()]);
  // A change of the system's appearance reaches the page at its next
  // frame, which a busy machine draws late: each row waits for it.
  await system('dark');
  await until(async () => (await root()).theme === 'dark');
  check('under System the page follows the system to dark', (await root()).theme === 'dark', await root());
  await key('Enter');
  await until(async () => (await st()).rows['page.mode'].changed);
  s = await st();
  r = await root();
  check('Enter gives Light: the page is light at once though the system is dark, the Mode is written, and its row says Changed', r.mode === 'light' && r.theme === 'light' && s.rows['page.mode'].value === 'Light' && s.rows['page.mode'].changed && same(posts('set-setting').map((p) => [p.key, p.value]), [['page.mode', 'light']]) && slk.settings['page.mode'] === 'light', [r, s.rows['page.mode'], posts('set-setting')]);
  check('... and every picture shows the one appearance the Mode gives', Object.values(s.shows).every((x) => x === 'light'), s.shows);
  await system('light');
  await wait();
  await key('Enter');
  await until(async () => (await root()).theme === 'dark');
  check('Enter again gives Dark: dark though the system is light', (await root()).mode === 'dark' && (await root()).theme === 'dark' && Object.values((await st()).shows).every((x) => x === 'dark'), [await root(), (await st()).shows]);
  await key('j');
  await key('j');
  await key('Enter');
  await until(async () => (await root()).id === 'ocean');
  r = await root();
  check('a palette under a Mode: Ocean, always dark, in its dark colours', r.id === 'ocean' && r.theme === 'dark' && r.ground === ANSWER.builtin.find((t) => t.id === 'ocean').dark['--ground'], r);
  await key('r');
  await until(async () => (await root()).id === 'default');
  await key('Home');
  await key('r');
  await until(async () => (await root()).mode === 'system');
  s = await st();
  check('r on the Mode\'s row resets it: System again, the page light with the system, nothing changed', (await root()).mode === 'system' && (await root()).theme === 'light' && !s.rows['page.mode'].changed && !('page.mode' in slk.settings) && !('page.theme' in slk.settings), [await root(), s.rows['page.mode'], slk.settings]);
}

// ---------- a theme is chosen at once ----------
const setsBefore = posts('set-setting').length;
const resetsBefore = posts('reset-setting').length;
await key('j');
await key('l');
await key('l');
await key('Enter');
await until(async () => (await st()).rows['page.theme'].changed);
s = await st();
r = await root();
check('Enter on Grove chooses it: the page takes its colours at once and the tile says Chosen', r.id === 'grove' && r.ground === ANSWER.builtin.find((t) => t.id === 'grove').light['--ground'] && same(s.chosen, ['grove']) && (await tileOf('grove')).chosen && !(await tileOf('default')).chosen, [r, s.chosen]);
check('... slk is sent the setting', same(posts('set-setting').slice(setsBefore).map((p) => [p.key, p.value]), [['page.theme', 'grove']]) && slk.settings['page.theme'] === 'grove', posts('set-setting'));
check('... the Theme row says Changed and offers Reset with its key, and the key line r', s.rows['page.theme'].changed && s.rows['page.theme'].reset === 'Resetr' && (await line()).includes('r Reset'), [s.rows['page.theme'], await line()]);
const before = await tileOf('ocean');
await key('j');
await key('h');
await key('h');
await key('Enter');
await until(async () => (await root()).id === 'ocean');
r = await root();
check('Ocean paints the page in its colours, in the system\'s appearance', r.id === 'ocean' && r.theme === 'light' && r.ground === ANSWER.builtin.find((t) => t.id === 'ocean').light['--ground'], r);
await system('dark');
await until(async () => (await root()).theme === 'dark');
r = await root();
check('... and follows the system to its dark colours', r.theme === 'dark' && r.ground === ANSWER.builtin.find((t) => t.id === 'ocean').dark['--ground'], r);
await system('light');
await until(async () => (await root()).theme === 'light');
const after = await tileOf('ocean');
check('choosing moves no tile', before.x === after.x && before.y === after.y && before.h === after.h, [before, after]);
await load();
check('a reload opens in the chosen theme: slk wrote it on the root', (await root()).id === 'ocean', await root());
await key(',');
check('Settings opens with the cursor on the chosen theme', (await st()).at === 'theme:ocean', (await st()).at);
await key('r');
await until(async () => !(await st()).rows['page.theme'].changed);
s = await st();
check('r resets the theme: Default again, the row no longer Changed, the override gone', (await root()).id === 'default' && !s.rows['page.theme'].changed && !s.rows['page.theme'].reset && !('page.theme' in slk.settings) && posts('reset-setting').length === resetsBefore + 1, [await root(), s.rows['page.theme'], slk.settings]);
await key('r');
check('r on a row that is not changed sends nothing', posts('reset-setting').length === resetsBefore + 1, posts('reset-setting'));

// A click chooses too, once the tile has been still.
await tab.untilClickActs();
await tab.click('.st-cell[data-theme="grove"] .st-tile');
await until(async () => (await root()).id === 'grove');
check('a click on a tile chooses it', (await root()).id === 'grove' && (await st()).at === 'theme:grove', [await root(), (await st()).at]);
// Choosing what Reset gives is no change: the row is deleted.
await tab.click('.st-cell[data-theme="default"] .st-tile');
await until(async () => (await root()).id === 'default' && !(await st()).rows['page.theme'].changed);
check('choosing the default again leaves no override and no Changed', (await root()).id === 'default' && !('page.theme' in slk.settings) && !(await st()).rows['page.theme'].changed, [slk.settings, (await st()).rows['page.theme']]);

// ---------- a row of two values ----------
if (process.env.PAGE_TEST_LOOK !== 'slk') {
  await toRow('page.look');
  check('the cursor is on Look, which shows T3', (await st()).at === 'row:page.look' && (await st()).rows['page.look'].value === 'T3', await st());
  await key('Enter');
  await until(async () => (await root()).look === 'slk');
  s = await st();
  check('Enter on Look gives it its other value: the slk look at once, written, Changed', (await root()).look === 'slk' && s.rows['page.look'].value === 'slk' && slk.settings['page.look'] === 'slk' && s.rows['page.look'].changed, [await root(), s.rows['page.look']]);
  // The slk look's stylesheet is one palette, dark, so Default has one
  // appearance there: the Mode does nothing, and says so.
  const picOf = (id) => js(`(() => { const p = document.querySelector('.st-cell[data-theme="${id}"] .st-tile > .st-pic'); return { look: p.dataset.look || '', ground: getComputedStyle(p).backgroundColor, page: getComputedStyle(document.body).backgroundColor, meta: p.closest('.st-cell').querySelector('.st-meta')?.textContent || '' }; })()`);
  let pic = await picOf('default');
  check('in the slk look Default is always dark: the page is drawn dark though the system is light, the Mode\'s row says why and its other choices are dimmed, and the cursor is still on Look',
    (await root()).theme === 'dark' && s.rows['page.mode'].why === 'Default is always dark in the slk look.' && same(s.rows['page.mode'].inert, ['Light', 'Dark']) && s.at === 'row:page.look', [await root(), s.rows['page.mode'], s.at]);
  check('... and Default\'s tile says "Always dark" under a picture in the page\'s own palette, while Ocean\'s still shows both of its palettes', pic.meta === 'Always dark' && pic.look === 'slk' && pic.ground === pic.page && s.shows.default === 'dark' && s.shows.ocean === 'both' && (await picOf('ocean')).meta === '', [pic, s.shows]);
  const expanded = () => js("document.querySelector('.pn-settings').getAttribute('aria-expanded')");
  check('the sidebar\'s Settings row says Settings is open', (await expanded()) === 'true', await expanded());
  await key('Escape');
  check('... and that it is closed, from the key that closed it', (await expanded()) === 'false', await expanded());
  await key('e', { ctrl: true });
  await until(async () => (await root()).look === 't3');
  check('Ctrl+E switches the look back through the same setting', (await root()).look === 't3' && !('page.look' in slk.settings), [await root(), slk.settings]);
  await key(',');
  s = await st();
  pic = await picOf('default');
  check('back in the t3 look Default follows the Mode again: the page light with the system, every choice of the Mode, no second line on its tile', (await root()).theme === 'light' && !s.rows['page.mode'].why && !s.rows['page.mode'].inert.length && s.shows.default === 'both' && pic.meta === '', [await root(), s.rows['page.mode'], s.shows.default, pic]);
}

// A setting slk applies when it starts.
await toRow('appearance.timestamp_format');
check('the cursor is on Time format', (await st()).at === 'row:appearance.timestamp_format', (await st()).at);
await tab.untilClickActs();
await tab.click('.st-row[data-key="appearance.timestamp_format"] .st-seg button[data-value="15:04"]');
await until(async () => (await st()).rows['appearance.timestamp_format'].changed);
s = await st();
check('a click on 24-hour saves it, and the row says slk has to start again to show it', s.rows['appearance.timestamp_format'].value === '24-hour' && s.rows['appearance.timestamp_format'].why === 'Restart slk to show 24-hour.' && slk.settings['appearance.timestamp_format'] === '15:04', s.rows['appearance.timestamp_format']);
check('... Reset shows its key on the cursor\'s row, and on no other', s.rows['appearance.timestamp_format'].reset === 'Resetr' && Object.entries(s.rows).every(([k, x]) => k === 'appearance.timestamp_format' || x.reset === '' || x.reset === 'Reset'), s.rows);
await tab.untilClickActs();
await tab.click('.st-row[data-key="appearance.timestamp_format"] .st-reset');
await until(async () => !(await st()).rows['appearance.timestamp_format'].changed);
s = await st();
check('a click on Reset puts 12-hour back, and nothing is due', s.rows['appearance.timestamp_format'].value === '12-hour' && !s.rows['appearance.timestamp_format'].why && !('appearance.timestamp_format' in slk.settings), s.rows['appearance.timestamp_format']);

// ---------- why a value is not the default ----------
slk.settingRows = {
  'appearance.timestamp_format': { value: '15:04:05', source: 'config', started: '15:04:05', words: '24-hour clock with seconds' },
  'sidebar.sort_dms_by_recency': { value: 'false', source: 'config' },
  'page.theme': { value: 'default', source: 'default', unavailable: 'harbor-night' },
};
await js('slk.settings.refresh()');
await wait();
s = await st();
check('a value from config.toml says so and that a choice here comes before it, with no Changed and no Reset', s.rows['sidebar.sort_dms_by_recency'].why === 'Set in config.toml. A choice here replaces it.' && !s.rows['sidebar.sort_dms_by_recency'].changed && !s.rows['sidebar.sort_dms_by_recency'].reset, s.rows['sidebar.sort_dms_by_recency']);
check('... and one Settings has no choice for is said in a reader\'s words, with neither choice filled', s.rows['appearance.timestamp_format'].why === 'Set in config.toml: 24-hour clock with seconds. A choice here replaces it.' && s.rows['appearance.timestamp_format'].value === null, s.rows['appearance.timestamp_format']);
check('a saved theme that is gone is named, with what shows in its place; its row says Changed beside Reset', s.rows['page.theme'].gone === '!harbor-night is not available. Showing Default.' && !!s.rows['page.theme'].reset && s.rows['page.theme'].changed, s.rows['page.theme']);
check('... and no tile is the chosen one: the page shows Default, which he did not choose', same(s.chosen, []), s.chosen);
await key('Home');
await key('j');
check('... so Enter on Default would choose it, and the key line says so', (await st()).at === 'theme:default' && (await line())[1] === '↵ Choose', [await st().then((x) => x.at), await line()]);
// Another slk takes the saved value away: Reset goes from the cursor's
// row, and its key r with it. Nothing is held and nothing is said of it:
// r resets nothing there now, and his next key acts where the cursor is.
slk.settingRows = {};
await js('slk.settings.refresh()');
await wait();
const resetsWere = posts('reset-setting').length;
await tab.key('r', { unseen: true });
await sleep(60);
const goneAt = { at: (await st()).at, reset: (await st()).rows['page.theme'].reset, sent: posts('reset-setting').length - resetsWere, said: await js("/Keys held|on its own/.test(document.body.innerText)") };
check('a Reset that goes with another slk\'s change takes its key with it: r there resets nothing, the cursor stays on Default, and the page says nothing of slk moving', goneAt.at === 'theme:default' && goneAt.reset === '' && goneAt.sent === 0 && !goneAt.said, goneAt);
const themesWere = posts('set-setting').length;
await tab.key('l', { unseen: true });
await sleep(60);
const nextAt = { at: (await st()).at, sent: posts('set-setting').length - themesWere + posts('reset-setting').length - resetsWere };
check('... and his next key acts where the cursor is: l moves the cursor from Default to the theme beside it, and writes nothing', /^theme:/.test(nextAt.at || '') && nextAt.at !== 'theme:default' && nextAt.sent === 0, nextAt);
// On a row another slk changes nothing of, his keys stay his.
await toRow('page.look');

// slk's cache did not answer: said at the top, not shown as nothing
// changed.
slk.settingsFailed = 'slk could not read the settings you changed. These are the ones it starts with.';
await js('slk.settings.refresh()');
await until(async () => !!(await st()).failed);
check('a cache that did not answer is said at the top of Settings', (await st()).failed === `!${slk.settingsFailed}`, (await st()).failed);
slk.settingsFailed = '';
await js('slk.settings.refresh()');
await until(async () => !(await st()).failed);

// ---------- another slk changes a setting ----------
slk.settings['page.theme'] = 'iris';
await js(`(dispatchEvent(new Event('focus')), 0)`);
await until(async () => (await root()).id === 'iris');
s = await st();
check('a change another slk saved shows when the page gets the focus: the theme, its tile, Changed', (await root()).id === 'iris' && same(s.chosen, ['iris']) && s.rows['page.theme'].changed, [await root(), s.chosen]);
delete slk.settings['page.theme'];
await js('slk.settings.refresh()');
await wait();
// Enter on a row gives the value after the one shown: one that came
// with no act of his waits until he has seen it.
await toRow('sidebar.sort_dms_by_recency');
const setsWas = posts('set-setting').length;
slk.settings['sidebar.sort_dms_by_recency'] = 'false';
await js('slk.settings.refresh()');
await tab.key('Enter', { unseen: true });
await sleep(60);
s = await st();
check('Enter on a row whose value another slk just changed does nothing, and says to look first, under the row', posts('set-setting').length === setsWas && s.rows['sidebar.sort_dms_by_recency'].refused === '!Direct messages order just changed. Look, then press Enter again.' && s.rows['sidebar.sort_dms_by_recency'].value === 'A to Z' && !(await toast()), [s.rows['sidebar.sort_dms_by_recency'], await toast()]);
await sleep(500);
await key('Enter');
await until(async () => (await st()).rows['sidebar.sort_dms_by_recency'].value === 'Recent first');
s = await st();
check('... and once he has seen it, Enter gives the next value, and what was said is gone', posts('set-setting').at(-1)?.value === 'true' && s.rows['sidebar.sort_dms_by_recency'].value === 'Recent first' && !s.rows['sidebar.sort_dms_by_recency'].refused && !('sidebar.sort_dms_by_recency' in slk.settings), [posts('set-setting').at(-1), slk.settings]);

// ---------- a write slk refuses ----------
slk.ownSettings = true;
state.refuseSet = 'Theme cannot be "grove".';
await key('Home');
await key('j');
await key('l');
await key('l');
await key('Enter');
await until(async () => !!(await st()).rows['page.theme'].refused);
s = await st();
check('a write slk refuses puts the old theme back and says why under the Theme row, in the panel and not in the key line', (await root()).id === 'default' && same(s.chosen, ['default']) && s.rows['page.theme'].refused === '!Theme cannot be "grove".' && !s.rows['page.theme'].changed && !(await toast()) && (await inView('.st-row[data-key="page.theme"] .st-refused')), [await root(), s.chosen, s.rows['page.theme'], await toast()]);
await key('h');
check('... until his next key', !(await st()).rows['page.theme'].refused, (await st()).rows['page.theme']);
slk.ownSettings = false;

// ---------- Ctrl+Y, the old key ----------
const sets = posts('set-setting').length;
await key('Escape');
await key('y', { ctrl: true });
check('Ctrl+Y, once the next theme, does nothing', (await root()).id === 'default' && posts('set-setting').length === sets && !/^Theme: /.test(await toast()), [await root(), await toast()]);
await key('?');
const groups = await js(`Object.fromEntries([...document.querySelectorAll('.allkeys section')].map((x) => [x.querySelector('h3').textContent, [...x.querySelectorAll('.row')].map((r) => r.querySelector('.keys').textContent.replace(/\\s+/g, '') + ' ' + r.querySelector('.what').textContent)]))`);
check('All keys lists the comma under Settings, and no key for the next theme', same(groups.Settings, [', Open Settings']) && same(groups.Look, ['Ctrl+E Switch look']) && !JSON.stringify(groups).includes('Ctrl+Y'), [groups.Settings, groups.Look]);
await key('Escape');

// ---------- custom themes ----------
const LONG = 'Harbor Night With A Very Long Name For Its Tile!!'; // 48 characters
const FOLDER = '/home/reader/themes';
const UNREAD = '2 more theme files are not read: slk reads the first 32.';
slk.themes = {
  ...ANSWER,
  folder: FOLDER,
  themes: [NIGHT, own(PAPER, 'long-name', LONG), { ...PAPER, origin: 'folder', path: `${FOLDER}/paper-light.json` }, own(NIGHT, 'shadowing', 'Shadowing', { over: true, redGreen: ['green'] })],
  skipped: [
    ...ANSWER.skipped,
    { file: 'no-colours.json', why: 'It has no colours.', origin: 'folder', path: `${FOLDER}/no-colours.json` },
    { file: 'too-big.json', why: 'It is over 616 KB.', origin: 'slk', path: `${SAVED}/too-big.json` },
    { file: 'unnamed.json', why: 'It has no name.', origin: 'slk', path: `${SAVED}/unnamed.json` },
    { file: 'zebra.json', why: 'Its JSON does not parse.', origin: 'folder', path: `${FOLDER}/zebra.json` },
    { file: '', why: UNREAD, origin: '', path: '' },
  ],
};
await tab.mouse(5, 5); // the pointer rests on no tile
await key(',');
await until(async () => (await st())?.custom.length === 4);
s = await st();
check('his theme files show under Custom, in the order of their ids', same(s.custom, ['harbor-night', 'long-name', 'paper-light', 'shadowing']) && !s.none, s.custom);
check('the Custom hint names each folder slk reads by its path', s.help === `Add takes one .json theme file. slk saves it in ${SAVED}. It also reads the theme files in ${FOLDER}.`, s.help);
const tiles = { night: await tileOf('harbor-night'), long: await tileOf('long-name'), paper: await tileOf('paper-light'), over: await tileOf('shadowing') };
check('a theme with one appearance says Always dark or Always light on its second line, then a red or a green among its state colours, and the folder a file slk only reads is from, by its path', tiles.night.meta === 'Always dark' && tiles.long.meta === 'Always light' && tiles.paper.meta === `Always light · from ${FOLDER}` && tiles.over.meta === `Always dark · states in green · over the copy in ${FOLDER}`, tiles);
check('... and its picture shows that appearance whatever the Mode', s.shows['harbor-night'] === 'dark' && s.shows['paper-light'] === 'light', s.shows);
check('a 48-character name is cut on its one line, whole in the title, and its tile is as tall as the others of its row, one of them with a second line that wraps', tiles.long.name === LONG && tiles.long.h === tiles.night.h && tiles.night.h === tiles.paper.h && (await js(`(() => { const n = document.querySelector('.st-cell[data-theme="long-name"] .st-nm'); return n.scrollWidth > n.clientWidth && n.closest('.st-tile').title === ${JSON.stringify(LONG)}; })()`)), tiles);
check('the first three broken files are named with why and their whole path, and the rest fold behind "Show 2 more that do not load", which counts files only',
  same(s.broken, [`broken.json does not load. Its JSON does not parse.${SAVED}/broken.json`, `no-colours.json does not load. It has no colours.${FOLDER}/no-colours.json`, `too-big.json does not load. It is over 616 KB.${SAVED}/too-big.json`]) && s.more === 'Show 2 more that do not load', [s.broken, s.more]);
check('... and the files slk does not read at all are said under the list, outside the fold', same(s.unread, [`!${UNREAD}`]), s.unread);
const inks = await js(`(() => { const b = document.querySelector('.st-broken'); const c = (e) => getComputedStyle(e).color; const amber = Object.assign(document.createElement('i'), { style: 'color: var(--amber)' }); b.append(amber); const out = { bang: c(b.querySelector('.st-bang')), amber: c(amber), words: c(b.querySelector('.txt')), file: c(b.querySelector('b')), path: c(b.querySelector('.st-path')), help: c(document.querySelector('.st-help')), label: c(document.querySelector('.st-lab')) }; amber.remove(); return out; })()`);
check('a broken file\'s line is amber in its "!" only: the reason in the page\'s ink, the path in the muted ink', inks.bang === inks.amber && inks.words !== inks.amber && inks.file === inks.label && inks.path === inks.help, inks);

// Remove shows on the tile under the cursor, only for a file slk saved.
await key('Home');
await key('j');
await key('j');
await key('j');
s = await st();
check('the cursor on a custom tile shows its Remove with its key, and the key line D', s.at === 'theme:harbor-night' && same(s.remove, [['theme:harbor-night', 'RemoveD']]) && (await line()).includes('D Remove'), [s.at, s.remove, await line()]);
const rm = await js(`(() => { const c = document.querySelector('.st-cell.at'); const b = c.querySelector('.st-remove').getBoundingClientRect(), pic = c.querySelector('.st-pic').getBoundingClientRect(), nm = c.querySelector('.st-cap').getBoundingClientRect(), meta = c.querySelector('.st-meta'); const range = document.createRange(); range.selectNodeContents(meta); const words = range.getBoundingClientRect(); return { underPicture: b.top >= pic.bottom - 0.5, underName: b.top >= nm.bottom - 6, inside: b.right <= c.getBoundingClientRect().right && b.bottom <= c.getBoundingClientRect().bottom + 0.5, clearOfWords: words.right <= b.left + 0.5 }; })()`);
check('Remove sits on the tile\'s second line at the right: off the picture, off the name\'s line, and clear of the line\'s words', rm.underPicture && rm.underName && rm.inside && rm.clearOfWords, rm);
await key('l');
await key('l');
s = await st();
check('a file from his themes folder has no Remove, and D is not offered', s.at === 'theme:paper-light' && s.remove.length === 0 && !(await line()).some((h) => h.startsWith('D ')), [s.at, s.remove, await line()]);
await key('D');
check('... and D there asks nothing', !(await st()).ask && posts('remove-theme').length === 0, await st());

// A write slk refuses while the Theme row's head is scrolled away: the
// reason is brought into view.
slk.ownSettings = true;
state.refuseSet = 'slk could not save the setting: its cache is read-only.';
await key('j');
const headAway = !(await inView('.st-row[data-key="page.theme"] .st-lab'));
await key('Enter');
await until(async () => !!(await st()).rows['page.theme'].refused);
check('a refusal under a row whose head was scrolled out of view is scrolled into view, whole', (await st()).at === 'theme:shadowing' && headAway && (await st()).rows['page.theme'].refused === `!${state.refuseSet}` && (await inView('.st-row[data-key="page.theme"] .st-refused')), [(await st()).at, headAway, (await st()).rows['page.theme']]);
slk.ownSettings = false;
await key('k');

// A theme with one appearance, chosen: the Mode does nothing.
await key('h');
await key('h');
await key('Enter');
await until(async () => (await root()).id === 'harbor-night');
check('Enter chooses his theme: the page takes its colours', (await root()).id === 'harbor-night' && (await root()).ground === NIGHT.vars['--ground'] && (await root()).theme === 'dark', await root());
s = await st();
check('while a theme with one appearance is chosen the Mode\'s row says so, and its other choices are dimmed', s.rows['page.mode'].why === 'Harbor Night is always dark.' && same(s.rows['page.mode'].inert, ['Light', 'Dark']) && s.rows['page.mode'].value === 'System', s.rows['page.mode']);
const modeSets = posts('set-setting').length;
// The Mode's row is at the sheet's top, out of view from a custom tile:
// g g brings it in, as a reader who means to click it scrolls there.
await key('Home');
await tab.untilClickActs();
await tab.click('.st-row[data-key="page.mode"] .st-seg button[data-value="light"]');
await wait();
await key('Enter');
check('... a click on one and Enter on the row send nothing, and the key line offers no Enter there', (await st()).at === 'row:page.mode' && posts('set-setting').length === modeSets && (await root()).theme === 'dark' && same(await line(), ['jk Move', 'Esc Close']), [posts('set-setting').slice(modeSets), await line()]);

// Remove asks first.
await key('j');
await key('j');
await key('j');
await key('D');
s = await st();
check('D asks first, naming the theme and its file whole, and says the page goes back to Default', s.at === 'theme:harbor-night' && s.ask === `Remove Harbor Night? It is the chosen theme, so the page goes back to Default. This deletes its file: ${NIGHT.path}` && posts('remove-theme').length === 0, [s.at, s.ask]);
check('... the key line is the question\'s, and the tile\'s own Remove is gone while it is open', same(await line(), ['↵ Remove', 'Esc Keep']) && s.remove.length === 0, [await line(), s.remove]);
const pathParts = await js(`[...document.querySelectorAll('.st-ask .st-path > span')].map((e) => [e.textContent, e.getClientRects().length])`);
check('... and its path can break after a "/" only: each folder\'s and the file\'s name is on one line', pathParts.map(([t]) => t).join('') === NIGHT.path && pathParts.every(([t, lines]) => lines === 1 && (t.endsWith('/') || t === 'harbor-night.json')), pathParts);
await key('Escape');
s = await st();
check('Esc keeps the theme and Settings stays open, its Remove back', !!s && !s.ask && s.custom.includes('harbor-night') && posts('remove-theme').length === 0 && s.at === 'theme:harbor-night' && s.remove.length === 1, s);
await key('D');
await key('Enter');
await until(async () => !(await st()).custom.includes('harbor-night'));
s = await st();
check('D then Enter removes it: the tile goes in the commit that settles it, the cursor is on the tile that took its place, and the Theme row is no longer Changed in that commit', s.at === 'theme:long-name' && !s.rows['page.theme'].changed, [s.at, s.rows['page.theme']]);
await until(async () => (await root()).id === 'default');
s = await st();
check('... slk was sent the file\'s name, and the page is back on Default with no override', same(posts('remove-theme').map((p) => p.file), ['harbor-night.json']) && !s.custom.includes('harbor-night') && (await root()).id === 'default' && !s.rows['page.theme'].changed && !('page.theme' in slk.settings), [posts('remove-theme'), s.custom, await root()]);
check('... and a confirmation says so, as every confirmation is said: a toast in the corner beside the panel, the key line in the slk look', await confirms(tab, 'Removed Harbor Night.'), await confirmed(tab));
check(slkLook ? '... where the Mode\'s row says Default is always dark in the slk look' : '... with the Mode\'s choices back', slkLook ? s.rows['page.mode'].why === 'Default is always dark in the slk look.' && same(s.rows['page.mode'].inert, ['Light', 'Dark']) : !s.rows['page.mode'].why && s.rows['page.mode'].inert.length === 0, s.rows['page.mode']);

// A broken file: the cursor reaches it, and D deletes one slk saved.
await toRow('page.look');
await key('k');
s = await st();
check('k from Look reaches "Show 2 more that do not load", which takes the cursor, and Enter there is Show', s.at === 'more' && s.more === 'Show 2 more that do not load' && (await line())[1] === '↵ Show', [s.at, s.more, await line()]);
await key('Enter');
s = await st();
check('Enter opens the rest in place, the cursor goes to the first of them, and the line of files slk does not read stays as it was', s.broken.length === 5 && !s.more && s.at === `broken:${SAVED}/unnamed.json` && same(s.unread, [`!${UNREAD}`]), [s.broken, s.at, s.unread]);
check('... a broken file slk saved offers Remove, the word a custom tile has, with its key', same(s.remove, [[`broken:${SAVED}/unnamed.json`, 'RemoveD']]) && (await line()).includes('D Remove'), [s.remove, await line()]);
await key('k');
await key('k');
s = await st();
check('one from his themes folder offers none', s.at === `broken:${FOLDER}/no-colours.json` && s.remove.length === 0 && !(await line()).some((h) => h.startsWith('D ')), [s.at, s.remove]);
await key('k');
await key('D');
s = await st();
check('D on a broken file slk saved asks, naming its path', s.ask === `Remove broken.json? This deletes the file: ${SAVED}/broken.json` && s.remove.length === 0, [s.ask, s.remove]);
await key('Enter');
await until(async () => (await st()).broken.length === 4);
check('... and Enter deletes it', posts('remove-theme').at(-1)?.file === 'broken.json' && (await st()).broken.length === 4, [posts('remove-theme'), (await st()).broken]);

// ---------- Add ----------
await key('Home');
await key('j');
const sea = themeFile('sea-glass.json', JSON.stringify({ name: 'Sea Glass', appearance: 'dark', colors: {} }));
await pick(() => key('a'), sea);
await until(async () => (await st()).custom.includes('sea-glass'));
s = await st();
const added = posts('add-theme').at(-1);
check('a opens the file dialog, and the file picked goes to slk by its name with its text', added?.file === 'sea-glass.json' && JSON.parse(added.text).name === 'Sea Glass', added);
check('the new theme\'s tile appears, the cursor lands on it, and it is not chosen', s.custom.includes('sea-glass') && s.at === 'theme:sea-glass' && same(s.chosen, ['default']) && (await root()).id === 'default', [s.custom, s.at, s.chosen]);
state.addWhy = 'slk already has a theme from a file named sea-glass.json (Sea Glass). Remove it first, or rename this file.';
await tab.untilClickActs();
await pick(() => tab.click('.st-add', { scroll: true }), sea);
await until(async () => !!(await st())?.said);
s = await st();
check('a click on Add theme opens it too; a file slk refuses is named with why and adds no tile', s?.said === `!sea-glass.json was not added. ${state.addWhy}` && s.custom.filter((x) => x === 'sea-glass').length === 1, s?.said);
const saidAt = await js(`(() => { const a = document.querySelector('.st-said'); const c = (e) => getComputedStyle(e).color; return { underHint: a.previousElementSibling === document.querySelector('.st-grp-help'), bang: c(a.querySelector('.st-bang')), gone: c(document.querySelector('.st-gone .st-bang')), words: c(a), goneWords: c(document.querySelector('.st-gone')) }; })()`);
check('... under the Custom hint, drawn as every line of what went wrong is: "!" in amber, the words in the page\'s ink', saidAt.underHint && saidAt.bang === saidAt.gone && saidAt.words === saidAt.goneWords && saidAt.words !== saidAt.bang, saidAt);
// Add theme stands right above its hint, and the a key adds only with
// the cursor in the picker, so the hint is out of view only in a window
// too short to show it with the picker's last stop: 500 px high, the
// cursor on the last broken file.
await tab.size(1440, 500);
await key('G');
if (await tab.endHold()) await key('G');
for (let i = 0; i < 10 && !/^(broken|theme):/.test((await st())?.at || ''); i++) await key('k');
const below = { at: (await st())?.at, hintAway: !(await inView('.st-grp-help')), said: (await st())?.said, held: await tab.banner() };
const refusedWas = posts('add-theme').length;
await pick(() => key('a'), sea);
await until(async () => posts('add-theme').length > refusedWas && !!(await st())?.said && (await inView('.st-said')));
check('a refused Add with its hint scrolled out of view brings what is said into view, whole', /^(broken|theme):/.test(below.at || '') && below.hintAway && !below.said && (await inView('.st-said')) && (await st())?.said === `!sea-glass.json was not added. ${state.addWhy}`, { below, inView: await inView('.st-said'), said: (await st())?.said, banner: await tab.banner() });
await tab.size(1440, 900);
await key('j');
if (await tab.endHold()) await key('j');
s = await st();
check('the refusal goes at his next key; the broken files stay', !s.said && s.broken.length === 4, s);
state.addWhy = '';
const big = themeFile('big.json', `{"name": "Big", "appearance": "dark", "colors": {}}${' '.repeat(1000000)}`);
const addsWas = posts('add-theme').length;
await key('Home');
await key('j');
await pick(() => key('a'), big);
await until(async () => !!(await st()).said);
check('a file too large for slk is not sent, and the page says the size slk allows, in KB', (await st()).said === '!big.json was not added. It is over 616 KB.' && posts('add-theme').length === addsWas, [(await st()).said, posts('add-theme').length]);

// ---------- the pointer ----------
// His own wheel brings another tile under his resting pointer, and a
// click at once chooses it: what his scroll brought there he aimed at
// (page.js, a click on what he aimed at; scrollers/table.mjs).
await key('Home');
const at = await js(`(() => { const r = document.querySelector('.st-cell[data-theme="t3-chat"]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
await tab.mouse(at[0], at[1]);
await sleep(500);
const rowH = (await tileOf('t3-chat')).h + 6;
await cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: at[0], y: at[1], deltaX: 0, deltaY: rowH });
const underNow = () => js(`document.elementFromPoint(${at[0]}, ${at[1]})?.closest('.st-cell')?.dataset.theme || ''`);
await until(async () => (await underNow()) !== 't3-chat', 1000);
const under = await underNow();
await tab.mouse(at[0] + 1, at[1], true);
await until(async () => (await root()).id === under);
check('his wheel in Settings brings another tile under his resting pointer, and a click at once chooses that tile', under !== 't3-chat' && under !== '' && (await root()).id === under, [under, await root(), await toast()]);

// What slk answers with no act of his (the read at the window's focus)
// leaves the list where his wheel put it, the cursor out of view: a list
// that went back to the cursor would put another tile under his click.
await key('Home');
await cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: at[0], y: at[1], deltaX: 0, deltaY: 4000 });
await sleep(400);
const place = () => js(`(() => { const b = document.querySelector('.st-body'), r = b.getBoundingClientRect(), c = b.querySelector('.at')?.getBoundingClientRect(); return { top: Math.round(b.scrollTop), cursorShows: !!c && c.bottom > r.top && c.top < r.bottom }; })()`);
const wheeled = await place();
await js(`(dispatchEvent(new Event('focus')), 0)`);
await sleep(600);
check('the settings read again with no act of his leave the list where his wheel put it, the cursor out of view', wheeled.top > 0 && !wheeled.cursorShows && (await place()).top === wheeled.top, [wheeled, await place()]);

// A press outside the panel closes it.
await tab.mouse(20, 450, true);
await wait();
check('a press beside the panel closes Settings and does nothing else', (await st()) === null, await st());

// ---------- slk starts again before it answers ----------
// slk takes a write (202) and starts again before it says how it went:
// the outcome never comes. The page settles the write when it learns
// slk is another process, says so under the row, and reads again.
delete slk.settings['page.theme'];
await load();
await key(',');
await toRow('sidebar.sort_dms_by_recency');
slk.ownSettings = true;
state.silent = true;
await key('Enter');
check('a write slk takes and does not answer shows the value he chose meanwhile', (await st()).rows['sidebar.sort_dms_by_recency'].value === 'A to Z' && posts('set-setting').at(-1)?.key === 'sidebar.sort_dms_by_recency', (await st()).rows['sidebar.sort_dms_by_recency']);
slk.push('head', { process: 'another-slk' });
await until(async () => !!(await st())?.rows['sidebar.sort_dms_by_recency'].refused, 3000);
await tab.endHold();
s = await st();
check('when slk has started again the write settles: the row says slk restarted, and shows what slk kept', s?.rows['sidebar.sort_dms_by_recency'].refused === '!slk restarted before it answered. This is what it kept.' && s.rows['sidebar.sort_dms_by_recency'].value === 'Recent first', s?.rows['sidebar.sort_dms_by_recency']);
state.silent = false;
slk.ownSettings = false;
slk.settings['page.look'] = (await root()).look === 't3' ? 'slk' : 't3';
const lookThen = slk.settings['page.look'];
await js(`(dispatchEvent(new Event('focus')), 0)`);
await until(async () => (await root()).look === lookThen);
check('... and Settings reads again from then on: another slk\'s change shows at the next focus, where a write never answered once held every read back', (await root()).look === lookThen, [await root(), lookThen]);
delete slk.settings['page.look'];
await js('slk.settings.refresh()');
await until(async () => (await root()).look !== lookThen);
await key('Escape');

// ---------- an answer older than his change ----------
// slk's answer to a read of the settings takes 200 ms to arrive here, so
// the one that began before his second Ctrl+E arrives after it: the look
// he chose stays, where the older answer once put the other look back.
const lookWas = (await root()).look;
await js(`(() => { window.__looks = []; window.__reads = 0; new MutationObserver(() => window.__looks.push(document.documentElement.dataset.look)).observe(document.documentElement, { attributes: true, attributeFilter: ['data-look'] }); const f = window.fetch; window.fetch = async (u, o) => { if (!String(u).includes('settings')) return f(u, o); window.__reads++; const r = await f(u, o); await new Promise((d) => setTimeout(d, 200)); return r; }; return 0; })()`);
await tab.key('e', { ctrl: true });
await until(() => js('window.__reads > 0'));
await tab.key('e', { ctrl: true });
await sleep(1200);
const looks = await js('window.__looks');
check('an answer to a read that began before his change and arrives after it changes nothing: Ctrl+E twice ends in the look it began in, with no look shown in between but the other one', looks.length === 2 && looks[1] === lookWas && looks[0] !== lookWas && (await root()).look === lookWas && !(await js('slk.holding()')), { lookWas, looks, now: await root() });

// ---------- what the page kept in cookies before Settings ----------
// The look and the theme were two cookies once. slk carries them over as
// it serves the page (settings.go, TestIndexCarriesTheOldCookiesOver):
// the page itself reads neither, and writes no setting but on his act.
slk.themes = { ...ANSWER, skipped: [] };
slk.settings = {};
for (const [name, v] of [['slk.page.look', slk.settingDefaults['page.look'] === 't3' ? 'slk' : 't3'], ['slk.page.theme', 'harbor-night']]) await js(`(document.cookie = ${JSON.stringify(`${name}=${v}; path=/; max-age=3600; samesite=strict`)}, 0)`);
const carried = posts('set-setting').length;
await load();
await sleep(400);
r = await root();
check('a page that opens with the old cookies of the look and the theme shows what slk served and writes no setting itself', posts('set-setting').length === carried && r.look === slk.settingDefaults['page.look'] && r.id === 'default', [posts('set-setting').slice(carried), r]);
for (const name of ['slk.page.look', 'slk.page.theme']) await js(`(document.cookie = ${JSON.stringify(`${name}=; path=/; max-age=0; samesite=strict`)}, 0)`);

// ---------- slk's answer before the page's last file ----------
// The page's files run in the order of their names, themes.js after
// settings.js. Here themes.js takes 600 ms more to arrive, so slk's
// answer to the first read of the settings would be there before it: the
// read waits for the page's files, where it once threw on themes that
// were not there yet.
const to = new URL(slk.url);
const front = http.createServer((req, res) => {
  const go = () => req.pipe(http.request({ host: to.hostname, port: to.port, path: req.url, method: req.method, headers: req.headers }, (r) => (res.writeHead(r.statusCode, r.headers), r.pipe(res))));
  if (req.url.endsWith('/themes.js')) setTimeout(go, 600);
  else go();
});
await new Promise((r) => front.listen(0, '127.0.0.1', r));
slk.settings['page.theme'] = 'iris';
// With it, a setting of this check's own, which no file of the page
// knows by name: slk lists it with a root attribute (internal/settings,
// PageAttr) and has it changed.
const OWN = 'page.check_only';
slk.settingList.push({ key: OWN, section: 'General', label: 'Check only', help: 'A setting this check invents.', choices: [{ value: 'one', label: 'One' }, { value: 'two', label: 'Two' }], attr: 'data-check-only' });
slk.settingDefaults[OWN] = 'one';
slk.settings[OWN] = 'two';
const ownAttr = () => js("document.documentElement.getAttribute('data-check-only')");
const errsWas = tab.scriptErrors().length;
await tab.open(`http://127.0.0.1:${front.address().port}${to.pathname}`);
await until(() => js('typeof slk !== "undefined" && !!slk.themes && slk.settings.value("appearance.timestamp_format") !== undefined'), 4000); // every file ran, and slk's answer is in
check('a page whose themes.js arrives after its other files reads the settings once every file ran: the saved theme shows and nothing throws', (await root()).id === 'iris' && (await js('slk.settings.value("page.theme")')) === 'iris' && tab.scriptErrors().length === errsWas, [await root(), tab.scriptErrors().slice(errsWas)]);

// ---------- a setting the page's files read, neither look nor theme ----------
check('a setting slk lists with a root attribute is on the root as the page opens', (await ownAttr()) === 'two', await ownAttr());
await tab.endHold();
delete slk.settings[OWN];
await js(`(dispatchEvent(new Event('focus')), 0)`);
await until(async () => (await ownAttr()) === 'one');
check('... another slk\'s change of it is on the root when the page gets the focus, with no reload', (await ownAttr()) === 'one', await ownAttr());
await key(',');
await toRow(OWN);
s = await st();
check('... Settings has its row, in its section, with the value it has', s.at === `row:${OWN}` && s.sections.find(([name]) => name === 'General')[1].includes(OWN) && s.rows[OWN].value === 'One' && !s.rows[OWN].changed, [s.at, s.sections, s.rows[OWN]]);
await sleep(600); // a value that came with no act of his waits until he has seen it
await key('Enter');
check('... and Enter on the row puts the next value on the root at once, and writes it', (await ownAttr()) === 'two' && posts('set-setting').at(-1)?.key === OWN && posts('set-setting').at(-1)?.value === 'two', [await ownAttr(), posts('set-setting').at(-1)]);

const errs = tab.scriptErrors();
check('no script errors', errs.length === 0, errs);
done();
