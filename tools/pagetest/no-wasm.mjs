// The page works in a browser with WebAssembly turned off (CLAUDE.md,
// "T3Slack works with WebAssembly off"). Chrome runs with V8 in jitless
// mode (--js-flags=--jitless), as a managed Chrome whose policy turns the
// JavaScript optimizer off does: the page has no WebAssembly at all. The
// Claude Code panel still shows its Markdown rendered (headings, a list,
// a table, a link, a highlighted code block), no script fails, and a few
// of the page's ordinary acts still work: l and h move the keys into the
// panel and out, i and Enter send a prompt, a theme chosen in Settings
// changes the theme.
// Run on lib.mjs's stub and headless Chrome; every name is invented.
//
//   node tools/pagetest/no-wasm.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { lookOf, stub, browser, check, done, sleep, fixture } from './lib.mjs';

const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const fx = (n) => read('session', 'markdown', `${n}.html`);
const OPEN = quiet('thread-state').match(/data-thread="([^"]*)"/)[1];

const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel-box'].map((n) => [n, () => read('merged', 'thread', `${n}.html`)])),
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
  action(b, res) {
    res.statusCode = 202;
    res.end();
  },
});

const page = await browser({ width: 1440, height: 900, flags: ['--js-flags=--jitless'] });
await page.open(s.url);
const { js } = page;
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
check('the page has no WebAssembly: typeof WebAssembly is "undefined"', (await js('typeof WebAssembly')) === 'undefined', await js('typeof WebAssembly'));

const { look } = await lookOf(page);
s.push('head', 'thread', 'box', 'pinned', 'thread-state', 'session');
await until(() => js(`(document.querySelector('#thread > .msgs')?.dataset.thread ?? '') === ${JSON.stringify(OPEN)}`));
if (look === 't3') {
  await page.asReader(`slk.pinned.view('thread')`);
  await until(() => js("!!document.querySelector('#session .sp-text')?.getClientRects().length"));
  const md = await js(`(() => {
    const t = document.querySelector('#session .sp-text');
    return { h: t.querySelectorAll('h1, h2, h3').length, li: t.querySelectorAll('ul > li').length, table: t.querySelectorAll('table td').length,
      link: t.querySelectorAll('a[href^="https:"]').length, code: t.querySelectorAll('.md-code .hl-k').length };
  })()`);
  check('the panel shows rendered headings, a list, a table, a link and a highlighted code block', md.h >= 3 && md.li >= 3 && md.table === 6 && md.link >= 2 && md.code >= 1, md);

  await page.asReader('(slk.session.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)');
  await page.key('l');
  const inPanel = await until(() => js('slk.session.active()'), 1000);
  await page.key('h');
  const out = await until(() => js('!slk.session.active()'), 1000);
  check('l moves the keys into the panel and h back out', inPanel && out, { inPanel, out });

  await js("(window.__nwToasts = [], (() => { const own = slk.toast; slk.toast = function (t, k) { window.__nwToasts.push(String(t)); return own.call(this, t, k); }; })(), true)");
  await page.key('l');
  await page.key('i');
  await until(() => js("document.activeElement?.id === 'session-box'"), 1000);
  await page.type('ship it');
  const typed = await js("[document.activeElement?.id, document.getElementById('session-box').value, document.getElementById('session-box').disabled, slk.session.active()]");
  // Enter sends only once the panel has been still (session.js): a
  // reader who looks first.
  const send = await js("(() => { const r = document.querySelector('#session .sp-send').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()");
  await page.untilClickActs(send);
  const from = s.posts.length;
  await page.key('Enter');
  await until(() => s.posts.length > from, 2000);
  const sent = s.posts.slice(from).find((p) => p.type === 'send-to-session');
  check('i and Enter send the prompt to the session', sent?.text === 'ship it', { typed, posts: s.posts.slice(from), toasts: await js('window.__nwToasts'), box: await js("document.getElementById('session-box').value") });
  await page.key('Escape');
}

// Settings (settings.js): the comma opens it with the cursor on the
// chosen theme, k goes up to the Mode's row, and Enter gives Light, and
// again Dark.
// In the slk look Default is always dark and its Mode does nothing:
// there l and Enter choose the next theme.
const slkLook = (await js('document.documentElement.dataset.look')) === 'slk';
const shows = () => js(`document.documentElement.dataset.${slkLook ? 'themeId' : 'theme'} || ""`);
const before = await shows();
await page.key(',');
await page.key(slkLook ? 'l' : 'k');
await page.key('Enter');
if (before === 'light') await page.key('Enter');
await until(async () => (await shows()) !== before, 1000);
const after = await shows();
await page.key('Escape');
check(slkLook ? 'a theme chosen in Settings changes the page (in the slk look, where the Mode does nothing under Default)' : 'a Mode chosen in Settings changes the page from light to dark or back', after !== before && s.posts.some((p) => p.type === 'set-setting' && p.key === (slkLook ? 'page.theme' : 'page.mode')), { before, after });

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: fast gate areas=server
