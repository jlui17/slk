// The page's two looks (look-t3.js, look-t3.css): the root's data-look,
// Ctrl+E, the look and the theme kept by slk as settings (no cookie, so
// across ports and in a browser that refuses storage), light and dark
// following the system, and every text on
// the page at 4.5:1 or more against what is under it, in the t3 look's
// light and dark, across the page's states. On fixture/scenes, a small
// Jump list and the emoji list; every person and message is invented.
// It sets its own look and theme, whatever PAGE_TEST_LOOK and
// PAGE_TEST_THEME say, and leaves a screenshot of each state.
//
//   node tools/pagetest/look-t3.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import path from 'node:path';
import { stub, browser, check, done, sleep, esc, fixture, MEASURE } from './lib.mjs';

const FIX = fixture('scenes');
const ids = Object.fromEntries(fs.readFileSync(path.join(FIX, 'ids.txt'), 'utf8').trim().split('\n').map((l) => l.split(' ')));

// ---------- the stub slk ----------
const state = { scene: 'thread', outcomes: [], over: {}, emojiGen: 0, jumpGen: 0 };
const EMOJI = { used: 2, emoji: [['thumbsup', '👍'], ['eyes', '👀'], ['tada', '🎉'], ['white_check_mark', '✅'], ['rocket', '🚀'], ['wrench', '🔧'], ['sparkles', '✨'], ['fire', '🔥']].map(([name, g]) => ({ name, react: name, html: g })) };
const HASH = '<span class="g" aria-hidden="true">#</span>';
const JUMP = [
  ['C2', 'lead', true, `${HASH}<span class="nm">launch-checklist</span><span class="pill" aria-label="2 mentions">2</span>`],
  ['C3', 'lead', true, `${HASH}<span class="nm">pricing-review</span><span class="dot" role="img" aria-label="unread"></span>`],
  ['C1', 'rest', false, `${HASH}<span class="nm">kiosk-app</span>`],
  ['C4', 'rest', false, `${HASH}<span class="nm">field-ops</span>`],
].map(([id, group, unread, html]) => ({ id, group, unread, html }));
const part = (name) => {
  if (name in state.over) return state.over[name];
  if (name === 'outcomes') return '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>';
  if (name === 'emoji') return state.emojiGen ? `<i data-gen="${state.emojiGen}"></i>` : '';
  if (name === 'jump') return state.jumpGen ? `<i data-team="T1" data-gen="${state.jumpGen}" data-wait="300"></i>` : '';
  const f = path.join(FIX, state.scene, `${name}.html`);
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
};
const ALL = ['head', 'thread', 'box', 'outcomes', 'links', 'list', 'channel-head', 'channel', 'channel-box', 'gone', 'edit', 'emoji', 'jump'];
const slk = await stub({
  part,
  parts: ALL,
  other: (name, req, res) => {
    if (req.method === 'GET' && name.startsWith('emoji')) {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(EMOJI));
      return true;
    }
    if (name.startsWith('jump?')) {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ team: 'T1', rows: JUMP }));
      return true;
    }
    return false;
  },
  action: (b, res) => {
    res.statusCode = 202;
    res.end();
    if (b.type === 'emoji-list') { state.emojiGen++; state.outcomes.push([b.id, 'done']); slk.push('emoji', 'outcomes'); }
    if (b.type === 'jump-list') { state.jumpGen++; setTimeout(() => slk.push('jump'), 20); }
  },
});
// The thread scene's channel with a link in it, for the links' contrast.
const LINKED = { channel: fs.readFileSync(path.join(FIX, 'thread', 'channel.html'), 'utf8').replace('past the first write.', 'past the <a href="https://example.com/export-log" target="_blank" rel="noopener noreferrer">first write</a>.') };
const answer = (id, st, why = '') => { state.outcomes.push([id, st, why]); slk.push('outcomes'); };

// ---------- headless Chrome ----------
const tab = await browser({ width: 1440, height: 900 });
const { cdp, js, size, shot } = tab;
const settle = () => sleep(250);
const key = async (k, o) => { await tab.key(k, o); await settle(); };
const click = async (sel) => { await tab.click(sel, { scroll: true }); await settle(); };
const system = (theme) => cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
const root = () => js(`({ look: document.documentElement.dataset.look, theme: document.documentElement.dataset.theme })`);
// A change of the system's appearance reaches the page at its next
// frame, which a busy machine draws late: a row waits for it.
const until = async (f, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(25)) if (await f()) return true;
  return false;
};
const stored = () => js(`(() => { try { const c = (k) => document.cookie.split('; ').find((x) => x.startsWith(k + '='))?.slice(k.length + 1) ?? null; return [c('slk.page.look'), c('slk.page.theme')]; } catch { return 'no storage'; } })()`);
const scriptErrors = () => tab.scriptErrors();
async function load() {
  state.outcomes = [];
  await tab.open(slk.url);
  await tab.seen();
  // A reload after slk moved opens held (page.js keeps the counter of his
  // last choice for the tab): he goes on.
  await tab.endHold();
}
async function scene(name, over = {}) {
  state.scene = name;
  state.over = over;
  slk.push(...ALL);
  await sleep(400);
  // A scene is slk changing the page under the reader: he goes on.
  await tab.endHold();
}

// This file sets the look and the theme, whatever the run's.
slk.settingDefaults['page.look'] = 't3';
await system('light');
await load();

// ---------- the look ----------
let r = await root();
check('the page opens in the t3 look, light under a light system', r.look === 't3' && r.theme === 'light', r);
const face = () => js(`getComputedStyle(document.body).fontFamily`);
const listW = () => js(`Math.round(document.getElementById('list').getBoundingClientRect().width)`);
check('the t3 look sets the system face and a 16rem list', (await face()).startsWith('-apple-system') && (await listW()) === 256, [await face(), await listW()]);
check('its colours come from the light tokens: the page #fcfcfc', (await js(`getComputedStyle(document.body).backgroundColor`)) === 'rgb(252, 252, 252)', await js(`getComputedStyle(document.body).backgroundColor`));

await system('dark');
await until(async () => (await root()).theme === 'dark');
r = await root();
check('a dark system turns the page dark at once, with no reload', r.theme === 'dark' && (await js(`getComputedStyle(document.body).backgroundColor`)) === 'rgb(0, 0, 0)', r);
check('following the system keeps nothing: no setting changed, and no cookie', JSON.stringify(slk.settings) === '{}' && JSON.stringify(await stored()) === '[null,null]', [slk.settings, await stored()]);

// The Mode is chosen in Settings (settings.js): the comma opens it with
// the cursor on the chosen theme, k goes up to the Mode's row, and Enter
// gives Light, the choice after System.
await key(',');
await key('k');
await key('Enter');
await key('Escape');
r = await root();
check('Light, chosen in Settings, turns it light against the system, and slk keeps that', r.theme === 'light' && slk.settings['page.mode'] === 'light', [r, slk.settings]);
await load();
check('... a reload keeps it', (await root()).theme === 'light', await root());
await key(',');
await key('k');
await key('r');
await key('Escape');
check('System again is the system\'s theme: dark, and nothing is kept', (await root()).theme === 'dark' && !('page.mode' in slk.settings), [await root(), slk.settings]);
await system('light');
await until(async () => (await root()).theme === 'light');
check('... so a light system turns it light', (await root()).theme === 'light', await root());
await key('y', { ctrl: true });
check('Ctrl+Y, once the key for the next theme, does nothing', (await root()).theme === 'light' && !('page.theme' in slk.settings) && !('page.mode' in slk.settings), [await root(), slk.settings]);

await key('e', { ctrl: true });
r = await root();
check('Ctrl+E switches to the slk look, and slk keeps it', r.look === 'slk' && slk.settings['page.look'] === 'slk', [r, slk.settings]);
check('the slk look is page.css\'s own: Avenir Next and a 232px list', (await face()).startsWith('"Avenir Next"') && (await listW()) === 232, [await face(), await listW()]);
await load();
check('... a reload keeps the slk look', (await root()).look === 'slk', await root());
// slk's page server takes a free port each time slk starts: the look is
// slk's setting, which it writes on the page it serves, so no cookie of
// one port has to reach another.
const elsewhere = await stub({ part, parts: ALL });
elsewhere.settings = { ...slk.settings };
await tab.open(elsewhere.url);
await tab.seen();
check('... and so does the page slk serves on another port after a restart, with no cookie', (await root()).look === 'slk' && elsewhere.url.split('/')[2] !== slk.url.split('/')[2] && JSON.stringify(await stored()) === '[null,null]', [await root(), elsewhere.url, await stored()]);
await load();
await key('e', { ctrl: true });
await load();
check('Ctrl+E switches back to t3, and a reload keeps it', (await root()).look === 't3' && !('page.look' in slk.settings), [await root(), slk.settings]);

// Keys typed in a box are text, not the page's.
// The reader's own click into the box and out of it (tab.asReader).
await tab.asReader(`document.getElementById('box').focus()`);
await key('e', { ctrl: true });
await key(',');
check('Ctrl+E and the comma with the cursor in a box switch nothing and open nothing', JSON.stringify(await root()) === JSON.stringify({ look: 't3', theme: 'light' }) && (await js(`document.querySelector('.st-shade').hidden`)) && (await js(`document.getElementById('box').value`)) === ',', [await root(), await js(`document.getElementById('box').value`)]);
await key('Backspace');
await tab.asReader(`document.activeElement.blur()`);

await key('?');
const look = await js(`[...[...document.querySelectorAll('.allkeys section')].find((s) => s.querySelector('h3').textContent === 'Look')?.querySelectorAll('.row') || []].map((r) => r.querySelector('.keys').textContent.replace(/\\s+/g, '') + ' ' + r.querySelector('.what').textContent)`);
check('All keys lists the look\'s key under Look', JSON.stringify(look) === JSON.stringify(['Ctrl+E Switch look']), look);
await key('Escape');

// A browser that refuses storage: the page works the same, and what he
// chooses is kept, since slk keeps it.
const deny = await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `Object.defineProperty(Document.prototype, 'cookie', { get() { throw new DOMException('denied', 'SecurityError'); }, set() { throw new DOMException('denied', 'SecurityError'); } });` });
await load();
const before = scriptErrors().length;
r = await root();
check('without storage the page opens in the t3 look, following the system', r.look === 't3' && r.theme === 'light' && (await stored()) === 'no storage', [r, await stored()]);
// The comma, k to the Mode's row, and Enter twice: Light, then Dark.
// Then Ctrl+E: in the slk look Default is always dark and the Mode's
// row does nothing, so the Mode is chosen first.
await key(',');
await key('k');
await key('Enter');
await until(() => slk.settings['page.mode'] === 'light');
await key('Enter');
await until(async () => (await root()).theme === 'dark');
await key('Escape');
await key('e', { ctrl: true });
await until(async () => (await root()).look === 'slk');
r = await root();
check('... and Ctrl+E and the Mode chosen in Settings still switch, with no script error', r.look === 'slk' && r.theme === 'dark' && slk.settings['page.mode'] === 'dark' && scriptErrors().length === before, [r, slk.settings, scriptErrors()]);
await load();
r = await root();
check('... and a reload keeps both', r.look === 'slk' && r.theme === 'dark', r);
await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier: deny.identifier });
slk.settings = {};
await load();

// ---------- contrast (MEASURE, lib.mjs) ----------
// The numbers the report names, each the lowest of its kind.
const NAMED = {
  'body text': (x) => x.kind === 'body',
  'muted text (a time)': (x) => x.kind === 'time',
  'the selected message or row': (x) => x.kind === 'selected',
  'the New line': (x) => x.kind === 'newline',
  'a link': (x) => x.kind === 'link',
  'a placeholder': (x) => x.kind === 'placeholder',
  'any text': () => true,
};
const low = { light: [], dark: [] };
let theme = 'light';
async function measure(label) {
  const m = await js(MEASURE);
  const bad = m.filter((x) => !(x.ratio >= 4.5));
  check(`${label}: every text is 4.5:1 or more (${m.length} measured, lowest ${Math.min(...m.map((x) => x.ratio))})`, m.length > 0 && bad.length === 0, bad.slice(0, 8));
  low[theme].push(...m);
  return m;
}
const sel = (selector) => js(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); return el ? el.className : null; })()`);

for (theme of ['light', 'dark']) {
  await system(theme);
  for (const w of [1440, 760]) {
    await size(w, 900);
    await scene('thread', LINKED);
    await load();
    await tab.mouse(5, 5, false);
    await settle();
    // slk opened the thread since his last key, which was in the
    // channel, and the reload puts his keys back where he put them: at
    // 760 that shows the channel, and l takes him to the thread.
    if (w === 760) await key('l');
    const tag = `${theme} ${w}`;
    const pic = (name) => shot(`t3-${theme}-${w}-${name}.png`);
    await measure(`${tag}, at rest`);
    await pic('rest');

    // The selected message, its bar and its time.
    await click(w === 1440 ? `#c-${ids.parent.replace('.', '\\.')} .body p` : `#m-${ids.reply.replace('.', '\\.')} .body p`);
    await measure(`${tag}, a message selected with its bar`);
    await pic('selected');

    // The keyboard in the list.
    if (w === 1440) {
      await key('h');
      check(`${tag}: h puts the keyboard in the list`, (await sel('.frame.list-keys')) !== null, null);
      await measure(`${tag}, the keyboard in the list`);
      await pic('list-keys');
      await key('l');
    }

    // The emoji picker on the selected message.
    await key('r');
    await sleep(400);
    check(`${tag}: r opens the emoji picker`, await js(`!document.getElementById('emoji-picker')?.hidden`), null);
    await measure(`${tag}, the emoji picker`);
    await pic('emoji');
    await key('Escape');

    // Jump.
    await key('p', { ctrl: true });
    await sleep(600);
    check(`${tag}: Ctrl+P opens Jump with its rows`, (await js(`document.querySelectorAll('.jump-row').length`)) >= 4, null);
    await measure(`${tag}, Jump`);
    await pic('jump');
    await key('Escape');

    // All keys.
    await key('?');
    await measure(`${tag}, All keys`);
    await pic('allkeys');
    await key('Escape');

    // A draft in the channel's box, resting.
    await scene('nothread', { 'channel-box': '<div data-team="T1" data-thread="C1/" data-draft="I will check the second bucket tonight." data-blocked="" data-placeholder="Message #data-exports"></div>' });
    await tab.mouse(5, 5, false);
    await settle();
    check(`${tag}: a draft rests in the box with its DRAFT tag`, await js(`!!document.querySelector('#col-chan .box.draft .drafttag')`), null);
    check(`${tag}: the channel's box carries one DRAFT tag`, await js(`document.querySelectorAll('#col-chan .box .drafttag').length === 1`), null);
    await measure(`${tag}, a box with a draft`);
    await pic('draft');

    // Writing, then a send Slack refuses.
    await scene('nothread');
    await click('#col-chan .dock textarea');
    await tab.type('A message that Slack will refuse.');
    await key('Enter');
    // The send goes behind the box's write into slk's box.
    await sleep(200);
    answer(slk.posts.filter((p) => p.type === 'send').at(-1).id, 'failed', 'Slack did not take the message (channel_not_found).');
    await sleep(300);
    check(`${tag}: the failed send says why over the box, which has its words again`, (await js(`document.querySelector('#col-chan .box-said .note[data-kind="failed"]')?.textContent || ''`)).includes('channel_not_found'), null);
    await measure(`${tag}, a failed send`);
    await pic('failed');
    await js(`document.activeElement.blur()`);

    // A notice under a message, and a refusal under one.
    await scene('notice');
    await load();
    await measure(`${tag}, a notice`);
    await pic('notice');
  }
}

// Bold reads bolder than the body around it, in both themes.
for (const theme of ['light', 'dark']) {
  await system(theme);
  await scene('thread');
  await load();
  const b = await js(`(() => { const s = document.querySelector('.msg .body strong'); const p = s.closest('p'); const a = getComputedStyle(s), q = getComputedStyle(p); return { bold: +a.fontWeight, body: +q.fontWeight, boldColor: a.color, bodyColor: q.color }; })()`);
  check(`${theme}: bold is 650 against body 400, and in the full ink, not the body's`, b.bold >= 650 && b.body === 400 && b.boldColor !== b.bodyColor, b);
}

// The lowest ratio of each kind, for the record.
for (const t of ['light', 'dark']) {
  for (const [label, is] of Object.entries(NAMED)) {
    const xs = low[t].filter(is).map((x) => x.ratio);
    console.log(`CONTRAST ${t} ${label}: lowest ${xs.length ? Math.min(...xs) : 'none'} of ${xs.length}`);
  }
}
const errs = scriptErrors().filter((l) => !l.includes('denied'));
check('no script errors', errs.length === 0, errs);
done();
