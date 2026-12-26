// The Claude Code panel's Markdown (internal/markdownhtml, rendered in Go;
// session-markdown.css): a session whose replies hold every construct
// (the fake claude's "write markdown", fixture/session/markdown) shows
// them rendered; its reply of hostile marks draws no element and no link
// the renderer did not mean; a link opens as a link in a Slack message
// does, in a new tab, and a press on one that just appeared is refused;
// code blocks and tables scroll sideways inside themselves, never the
// panel; and the transcript stays at its end while replies come. Shot at
// 1440 in the look and theme the run sets (PAGE_TEST_THEME), and in a
// theme file. Run on lib.mjs's stub and headless Chrome; every name is
// invented.
//
//   node tools/pagetest/session-markdown.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import path from 'node:path';
import { lookOf, stub, browser, check, done, sleep, fixture } from './lib.mjs';

const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const fx = (st, n) => read('session', st, `${n}.html`);
const OPEN = quiet('thread-state').match(/data-thread="([^"]*)"/)[1];
const THEMES = JSON.parse(read('themes', 'answer.json'));

const state = { name: 'markdown', session: null };
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel-box'].map((n) => [n, () => read('merged', 'thread', `${n}.html`)])),
  head: () => quiet('head'),
  thread: () => quiet('thread'),
  box: () => quiet('box'),
  pinned: () => fx(state.name, 'pinned'),
  'thread-state': () => fx(state.name, 'thread-state'),
  session: () => state.session ?? fx(state.name, 'session'),
};
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
  },
  other: (name, req, res) => {
    if (req.method !== 'GET' || name !== 'themes') return false;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(THEMES));
    return true;
  },
});

const page = await browser({ width: 1440, height: 900 });
await page.open(s.url);
const { js } = page;
const { look } = await lookOf(page);
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
const show = async (name, session = null) => {
  state.name = name;
  state.session = session;
  s.push('head', 'thread', 'box', 'pinned', 'thread-state', 'session');
  return until(() => js(`(document.querySelector('#thread > .msgs')?.dataset.thread ?? '') === ${JSON.stringify(OPEN)} && !!document.querySelector('#session .sp-text')`));
};
const talkAt = () => js(`(() => { const t = document.querySelector('#session .sp-scroll'); return { atEnd: t.scrollTop + t.clientHeight >= t.scrollHeight - 4, top: Math.round(t.scrollTop), height: t.scrollHeight }; })()`);

if (look !== 't3') {
  // ---------- the slk look: no panel ----------
  await show('markdown');
  check('slk: the panel does not show', !(await js("!!document.getElementById('session')?.getClientRects().length")));
  check('no script errors', !page.scriptErrors().length, page.scriptErrors());
  done();
}

await page.asReader(`slk.pinned.view('thread')`);
check('the panel shows the session with the Markdown replies', await show('markdown'));

// ---------- every construct ----------
const md = await js(`(() => {
  const p = document.querySelector('#session .sp-talk, #session .sp-scroll');
  const first = p.querySelector('.sp-text');
  const q = (sel, root = first) => [...root.querySelectorAll(sel)];
  const text = (sel, root = first) => q(sel, root).map((e) => e.textContent.trim());
  const px = (sel) => parseFloat(getComputedStyle(first.querySelector(sel)).fontSize);
  const bg = (el) => el && getComputedStyle(el).backgroundColor;
  const go = q('.md-code').find((c) => c.querySelector('.md-lang')?.textContent === 'go');
  const diff = q('.md-code').find((c) => c.querySelector('.md-lang')?.textContent === 'diff');
  return {
    h1: text('h1'), h2: text('h2'), h3: text('h3'), h4: text('h4'),
    sizes: { h1: px('h1'), h2: px('h2'), h3: px('h3'), h4: px('h4'), p: px('p') },
    strong: text('strong'), em: text('em'), del: text('del'), inline: text('p > code'),
    bullets: q('ul > li').length, ordered: text('ol > li'),
    tasks: q('li.md-task').map((li) => [li.querySelector('.md-box').classList.contains('md-done'), li.querySelector('.md-box').getAttribute('aria-label'), li.textContent.trim()]),
    quote: text('blockquote'), heads: text('th'), cells: q('td').length, right: text('th.md-r'), center: text('th.md-c'),
    goTokens: go ? ['hl-k', 'hl-c', 'hl-f', 'hl-n', 'hl-o'].filter((c) => go.querySelector('.' + c)) : [],
    goInk: go ? [getComputedStyle(go.querySelector('.hl-k')).color, getComputedStyle(go.querySelector('code')).color] : [],
    diff: diff ? { add: diff.querySelector('.d-add')?.textContent, del: diff.querySelector('.d-del')?.textContent, addBg: bg(diff.querySelector('.d-add')), delBg: bg(diff.querySelector('.d-del')), ctxBg: bg(diff.querySelector('.d-ctx')) } : null,
    hr: q('hr').length, image: text('.md-img'), imageLoads: q('img').length,
    links: q('a').map((a) => [a.textContent, a.getAttribute('href'), a.target, a.rel, a.title]),
  };
})()`);
check('every construct renders: headings h1 to h4, bold, italic, struck, inline code', JSON.stringify([md.h1, md.h2, md.h3, md.h4]) === JSON.stringify([['Release notes'], ['What changed'], ['Smaller steps'], ['Four']])
  && md.strong.includes('passes') && md.em.includes('one') && md.del.includes('no') && md.inline.includes('make check'), md);
check('headings are small steps: h1 > h2 > h3 > the text, h4 the text\'s size', md.sizes.h1 > md.sizes.h2 && md.sizes.h2 > md.sizes.h3 && md.sizes.h3 > md.sizes.p && md.sizes.h4 === md.sizes.p && md.sizes.h1 <= md.sizes.p + 3, md.sizes);
check('lists: bullets, an ordered list nested in one, and task marks (a done box and an open one, each named, no checkbox)',
  md.bullets >= 3 && JSON.stringify(md.ordered) === JSON.stringify(['First the summary', 'Then the table'])
  && JSON.stringify(md.tasks.map((t) => t.slice(0, 2))) === JSON.stringify([[true, 'Done'], [false, 'Not done']]) && !(await js("!!document.querySelector('#session input')")), md);
check('a quote, a table with its alignment, a rule', md.quote[0]?.startsWith('A quote from the thread,') && JSON.stringify(md.heads) === JSON.stringify(['File', 'Lines', 'State']) && md.cells === 6 && md.right[0] === 'Lines' && md.center[0] === 'State' && md.hr === 1, md);
check('the go block is highlighted (keyword, comment, function, number, operator), its keyword in another ink than the code', md.goTokens.length === 5 && md.goInk[0] !== md.goInk[1], md);
check('the diff\'s + and - lines keep their sign and sit on two different grounds, neither the context\'s', md.diff && md.diff.add === '+new line' && md.diff.del === '-old line'
  && md.diff.addBg !== md.diff.delBg && md.diff.addBg !== md.diff.ctxBg && md.diff.delBg !== md.diff.ctxBg, md.diff);
check('an image is not loaded: its alt text and its address, as a link', md.image[0]?.includes('The chart') && md.imageLoads === 0 && md.links.some(([t, h]) => t === 'https://example.com/chart.png' && h === t), md);
check('every link opens in a new tab with no referrer, and its title says where it goes', md.links.length === 3 && md.links.every(([, h, t, r, ti]) => /^https:/.test(h) && t === '_blank' && r === 'noopener noreferrer' && ti === h), md.links);
const msgLink = await js(`(() => { const a = document.querySelector('#thread article.msg a[href^="http"]'); return a ? [a.target, a.rel] : null; })()`);
check('a link in a Slack message on the page has the same target and rel', !msgLink || (msgLink[0] === '_blank' && msgLink[1] === 'noopener noreferrer'), msgLink);

// ---------- a code block's Copy ----------
// What it hands the page's clipboard write (slk.copy, copy.js), which
// copy.mjs checks against the browser's clipboard.
await js(`(() => { window.__copied = []; window.__mdToasts = []; slk.copy = async (t) => { window.__copied.push(await t); return ''; }; const own = slk.toast; slk.toast = function (t, k) { window.__mdToasts.push(String(t)); return own.call(this, t, k); }; return true; })()`);
const blockOf = (lang) => `[...document.querySelectorAll('#session .sp-text .md-code')].find((c) => c.querySelector('.md-lang')?.textContent === '${lang}')`;
await js(`(${blockOf('go')}).scrollIntoView({ block: 'center' }), true`);
const goCopy = await js(`(() => { const r = (${blockOf('go')}).querySelector('.md-copy').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
await page.mouse(goCopy[0], goCopy[1], true);
await until(() => js('window.__copied.length === 1'));
// The second Copy is pressed elsewhere than the first: a press within
// 4 px and 500 ms of the last is its next click (page.js, multiClick),
// and one on another control is refused.
await js(`(${blockOf('diff')}).scrollIntoView({ block: 'end' }), true`);
const diffCopy = await js(`(() => { const r = (${blockOf('diff')}).querySelector('.md-copy').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
await page.mouse(diffCopy[0], diffCopy[1], true);
await until(() => js('window.__copied.length === 2'));
const copied = { texts: await js('window.__copied'), toasts: await js('window.__mdToasts'), apart: Math.hypot(goCopy[0] - diffCopy[0], goCopy[1] - diffCopy[1]) };
check('a code block\'s Copy puts its code on the clipboard, line by line, and says so', copied.texts[0] === '// Hit says whether key is cached.\nfunc (c *Cache) Hit(key string) bool {\n\treturn c.m[key] != nil && len(key) > 3\n}'
  && copied.texts[1] === '@@ -1,2 +1,2 @@\n-old line\n+new line\n context' && copied.toasts.filter((t) => t === 'Copied the code').length === 2 && copied.apart > 4, copied);

// ---------- hostile marks stay text ----------
const bad = await js(`(() => {
  const p = document.getElementById('session');
  const els = [...p.querySelectorAll('*')];
  const hostile = [...p.querySelectorAll('.sp-text')].find((t) => t.textContent.includes('Hostile marks'));
  return {
    elements: els.filter((e) => ['script', 'img', 'iframe', 'style', 'object', 'embed', 'link', 'meta', 'input', 'form'].includes(e.localName)).map((e) => e.localName),
    handlers: els.flatMap((e) => [...e.attributes].filter((a) => /^on/i.test(a.name)).map((a) => e.localName + ' ' + a.name)),
    ids: els.filter((e) => e.closest('.sp-text') && (e.id || e.getAttribute('name') || e.getAttribute('style'))).map((e) => e.outerHTML.slice(0, 80)),
    schemes: [...p.querySelectorAll('a[href]')].map((a) => new URL(a.getAttribute('href'), location.href).protocol).filter((s) => !['http:', 'https:', 'mailto:'].includes(s)),
    shown: hostile?.textContent || '',
    links: hostile ? hostile.querySelectorAll('a').length : -1,
  };
})()`);
check('nothing hostile becomes an element: no script, img, iframe, style or input, no event-handler attribute, no id, name or style from the text', !bad.elements.length && !bad.handlers.length && !bad.ids.length, bad);
check('no link has a scheme outside http, https and mailto, and the hostile reply has no link at all', !bad.schemes.length && bad.links === 0, bad);
check('the hostile reply shows its marks as text', ['<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '<a href="javascript:alert(1)" onclick="alert(1)">raw link</a>', 'fmt.Println("<b>not bold</b>")'].every((t) => bad.shown.includes(t)), bad.shown);

// ---------- wide things scroll inside themselves ----------
const wide = await js(`(() => {
  const p = document.getElementById('session');
  const talk = p.querySelector('.sp-scroll');
  const t = [...p.querySelectorAll('.sp-text')].find((e) => e.textContent.includes('scroll sideways'));
  const pre = t.querySelector('.md-code pre');
  const table = t.querySelector('.md-table');
  return { panel: [p.scrollWidth, p.clientWidth], talk: [talk.scrollWidth, talk.clientWidth], pre: [pre.scrollWidth, pre.clientWidth, getComputedStyle(pre).overflowX], table: [table.scrollWidth, table.clientWidth, getComputedStyle(table).overflowX] };
})()`);
check('a long code block and a wide table scroll sideways inside themselves; the panel and the transcript do not', wide.pre[0] > wide.pre[1] && wide.pre[2] === 'auto' && wide.table[0] > wide.table[1] && wide.table[2] === 'auto'
  && wide.panel[0] <= wide.panel[1] + 1 && wide.talk[0] <= wide.talk[1] + 1, wide);

// ---------- shots ----------
await js(`(() => { const t = document.querySelector('#session .sp-scroll'); t.scrollTop = 0; return true; })()`);
await sleep(150);
await page.shot('session-markdown-1440-top.png');
await js(`(() => { const t = document.querySelector('#session .sp-scroll'); const w = [...t.querySelectorAll('.sp-text')].find((e) => e.textContent.includes('Hostile marks')); t.scrollTop = w.offsetTop - 20; return true; })()`);
await sleep(150);
await page.shot('session-markdown-1440-middle.png');
await js(`(() => { const t = document.querySelector('#session .sp-scroll'); t.scrollTop = t.scrollHeight; return true; })()`);
await sleep(150);
await page.shot('session-markdown-1440-wide.png');

// ---------- the transcript keeps to its end as replies come ----------
const texts = (n) => until(() => js(`document.querySelectorAll('#session .sp-text').length === ${n}`));
await show('markdown-start');
await texts(1);
await sleep(100);
const start = await talkAt();
await show('markdown');
await texts(3);
await sleep(100);
const grown = await talkAt();
// More replies, as slk would draw them: copies of the first reply,
// which slk rendered, at the transcript's end.
const full = fx('markdown', 'session');
const reply = full.match(/<div class="sp-text">[\s\S]*?<\/div><div class="sp-text">/)[0].replace(/<div class="sp-text">$/, '');
const talkEnd = '</div><div class="sp-card"';
const more = (n) => full.replace(talkEnd, reply.repeat(n) + talkEnd);
const ends = [];
for (const n of [1, 2, 3]) {
  state.session = more(n);
  s.push('session');
  await texts(3 + n);
  await sleep(100);
  ends.push(await talkAt());
}
check('the transcript stays at its end as the Markdown replies come and grow it', start.atEnd && grown.atEnd && grown.height > start.height && ends.every((e) => e.atEnd) && ends[2].height > ends[0].height, { start, grown, ends });
await js(`(() => { const t = document.querySelector('#session .sp-scroll'); t.scrollTop = 0; return true; })()`);
await sleep(150);
state.session = more(4);
s.push('session');
await texts(7);
await sleep(100);
const up = await talkAt();
check('a reader who scrolled up keeps the place as a reply comes', !up.atEnd && up.top === 0, up);

// ---------- a link's press ----------
// The links of a reply that just came are new under the pointer: the
// page refuses a press on one until it has been still, as on any control.
await js(`(() => { window.__mdToasts = []; const own = slk.toast; slk.toast = function (t, k) { window.__mdToasts.push(String(t)); return own.call(this, t, k); }; return true; })()`);
await js(`(() => { const t = document.querySelector('#session .sp-scroll'); t.scrollTop = t.scrollHeight; return true; })()`);
await sleep(150);
const tabs0 = (await page.tabs()).length;
state.session = more(5);
s.push('session');
await texts(8);
const fresh = await js(`(() => { const all = document.querySelectorAll('#session .sp-text'); const a = [...all[all.length - 1].querySelectorAll('a')].find((x) => x.textContent === 'design doc'); a.scrollIntoView({ block: 'center' }); const r = a.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, waits: slk.clickWaits(r.left + r.width / 2, r.top + r.height / 2) }; })()`);
page.refusedPress('a press on a link of a reply that just came');
await page.mouse(fresh.x, fresh.y, true);
await until(() => js('window.__mdToasts.length > 0'), 500);
const early = { waits: fresh.waits, toasts: await js('window.__mdToasts.slice()'), tabs: (await page.tabs()).length - tabs0 };
check('a press on a link that just came opens nothing, and the page says it moved', early.waits > 0 && early.tabs === 0 && early.toasts.includes('The page moved. Click again.'), early);
const posts0 = s.posts.length;
await page.click(`#session .sp-text:last-of-type a[title="https://example.com/design"]`);
await until(async () => (await page.tabs()).length > tabs0, 2000);
const opened = (await page.tabs()).filter((t) => t.url.startsWith('https://example.com/design'));
check('once still, a click on the link opens it in a new tab, and slk is sent nothing', opened.length === 1 && s.posts.length === posts0, { opened: opened.map((t) => t.url), posts: s.posts.slice(posts0).map((p) => p.type) });

// ---------- a theme file ----------
await show('markdown');
// The theme is a setting slk keeps (lib.mjs, the stub's settings), which
// the page reads again when it is told to.
s.settings['page.theme'] = 'harbor-night';
await js('slk.settings.refresh()');
await sleep(150);
const theme = await js('document.documentElement.dataset.themeId');
const ink = await js(`(() => { const k = document.querySelector('#session .md-code .hl-k'); const i = document.createElement('i'); i.style.color = 'var(--blue)'; document.body.append(i); const blue = getComputedStyle(i).color; i.remove(); return [getComputedStyle(k).color, blue]; })()`);
check('in a theme file, the code\'s keyword takes the theme\'s accent', theme === 'harbor-night' && ink[0] === ink[1] && ink[0] !== md.goInk[0], { theme, ink, before: md.goInk[0] });
await js(`(() => { const t = document.querySelector('#session .sp-scroll'); t.scrollTop = 0; return true; })()`);
await sleep(150);
await page.shot('session-markdown-1440-theme-file.png');

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=session
