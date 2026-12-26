// A rich text list in an app's Home (apphome.css) is spaced as the same
// list is in a message (page.css, "Lists"): as far in from the text's
// edge, its rows as far apart, as far from the lines above and below it.
// The Home and the thread are internal/gui's own rendering of one
// invented rich text (fixture/home-lists, TestHomeListsFixtures), and
// each measure is read from both and compared. Run on lib.mjs's stub and
// headless Chrome.
//
//   node tools/pagetest/home-lists.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, fixture } from './lib.mjs';

const J = JSON.stringify;
const part = (name) => () => fs.readFileSync(fixture('home-lists', name), 'utf8');
const threadParts = {
  head: () => '<div class="head-in" data-title="Thread in #market"><span class="where">#market</span><span class="chan">Thread from Ines Okafor</span></div>',
  thread: part('thread.html'),
  box: () => '<div data-team="T1" data-thread="C1/1796290860.000100" data-draft="" data-hold="" data-acks="" data-blocked="" data-also="Also send to #market"></div>',
  outcomes: () => '<div></div>',
};
const homeParts = {
  'channel-head': () => '<div class="head-in" data-title="slk"><span class="chan">slk</span></div>',
  channel: () => '<div class="msgs" data-team="" data-thread=""><p class="empty">slk is showing Home.</p></div>',
  'view-apphome': part('apphome.html'),
  outcomes: () => '<div></div>',
};
const thread = await stub({ part: (n) => threadParts[n]?.(), parts: Object.keys(threadParts) });
const home = await stub({ part: (n) => homeParts[n]?.(), parts: Object.keys(homeParts) });
const page = await browser({ width: 1440, height: 900 });
const { js } = page;

// measure reads the rich text under root: a line, a bullet list, a list
// nested in it, one more bullet, a line, a numbered list. Every number
// is a distance in px between two of its boxes, so the two places can
// set their type differently and still be compared.
const measure = (root) => js(`(() => {
  const r = document.querySelector(${J(root)});
  if (!r) return null;
  const box = (el) => el.getBoundingClientRect();
  const px = (n) => Math.round(n * 10) / 10;
  const lines = [...r.querySelectorAll(':scope > p')];
  const [first, nested, last, numbered] = [...r.querySelectorAll(':scope > ul, :scope > ol')];
  const text = (list, i) => box(list.children[i].querySelector('p'));
  const from = (list) => px(text(list, 0).left - box(lines[0]).left);
  return {
    indent: { bullet: from(first), nested: from(nested), numbered: from(numbered) },
    rows: { bullet: px(text(first, 1).top - text(first, 0).bottom), numbered: px(text(numbered, 1).top - text(numbered, 0).bottom), rowOverItsText: px(box(first.children[1]).height - text(first, 1).height) },
    around: { underTheLineAbove: px(text(first, 0).top - box(lines[0]).bottom), nestedUnderItsList: px(text(nested, 0).top - text(first, 1).bottom), nextLineUnderIt: px(box(lines[1]).top - text(last, 0).bottom) },
    marker: getComputedStyle(first.children[0], '::marker').color,
  };
})()`);

await page.open(thread.url);
await sleep(600);
const msg = await measure('[id="m-1796291880.000100"] .body');
await page.shot('home-lists-message-1440.png');
await page.open(home.url);
await sleep(600);
const hm = await measure('.vw.home .hblock:has(> ul)');
await page.shot('home-lists-home-1440.png');

check('the message and the Home both draw the rich text: a line, three lists and a numbered one', !!msg && !!hm, [msg, hm]);
check('a list in an app\'s Home starts as far in from its text\'s edge as in a message: a bullet list, a nested one and a numbered one', !!hm && J(hm.indent) === J(msg?.indent), { message: msg?.indent, home: hm?.indent });
check('its rows are as far apart as in a message, and a row is no taller than its text', !!hm && J(hm.rows) === J(msg?.rows), { message: msg?.rows, home: hm?.rows });
check('it stands as far under the line above it as in a message, a nested list as far under its list, and the next line as far under it', !!hm && J(hm.around) === J(msg?.around), { message: msg?.around, home: hm?.around });
check('its bullets are the message\'s quiet colour', !!hm && hm.marker === msg?.marker, { message: msg?.marker, home: hm?.marker });

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=composer
