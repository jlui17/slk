// Folded messages and the search in a conversation (searchhere.js): a
// search that stops on a message one of the reader's rules folds shows
// it whole, and opens the run's line it is folded away in. The rows are
// the ones slk draws for an invented channel with one rule
// (internal/gui, TestFoldRulesFixtures). Run on lib.mjs's stub and
// headless Chrome; every person and message is invented.
//
//   node tools/pagetest/foldrules-search.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, fixture } from './lib.mjs';

const read = (n) => fs.readFileSync(fixture('foldrules', `${n}.html`), 'utf8');
const channel = read('channel');
const PLACE = `${channel.match(/data-team="([^"]*)"/)[1]} ${channel.match(/data-thread="([^"]*)"/)[1]}`;
// The channel's three folded messages, a run: the first and the last.
const folded = [...channel.matchAll(/id="c-([0-9.]+)" data-fold-rule/g)].map((m) => m[1]);
const state = { search: null }; // slk's search: { ts, index }
const parts = {
  'channel-head': () => read('channel-head'),
  channel: () => channel,
  'search-here': () => (state.search ? `<div data-place="${PLACE}" data-query="round" data-terms="round" data-index="${state.search.index}" data-count="2" data-ts="${state.search.ts}"></div>` : ''),
  outcomes: () => '<div></div>',
};
const s = await stub({ part: (n) => parts[n]?.(), parts: Object.keys(parts) });
const page = await browser({ width: 1100, height: 900 });
const { js } = page;
await page.open(s.url);

const until = async (fn, ms = 6000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
// rows is what the channel shows of its folded messages, top to bottom:
// 'run', 'line' or 'whole' for each row that takes room.
const rows = () => js(`[...document.querySelectorAll('#channel .msgs > .msg')].filter((m) => m.getBoundingClientRect().height > 0 && (m.matches('.fm-run') || m.dataset.foldRule))
  .map((m) => (m.matches('.fm-run') ? 'run' : m.matches('.fm-folded') ? 'line ' + m.id : 'whole ' + m.id))`);
const bar = () => js("(() => { const b = document.querySelector('.sh-bar'); return b && !b.hidden ? b.textContent.replace(/\\s+/g, ' ').trim() : ''; })()");

let got = await rows();
check('the channel\'s three folded messages are one run\'s line', JSON.stringify(got) === '["run"]', got);

state.search = { ts: folded[2], index: 0 };
s.push('search-here');
await until(async () => (await rows()).length > 1);
got = await rows();
check('a search that stops on a message folded away in a run opens the run and shows that message whole, the others still as lines',
  JSON.stringify(got) === JSON.stringify(['run', `line c-${folded[0]}`, `line c-${folded[1]}`, `whole c-${folded[2]}`]), [got, await bar()]);

await page.asReader(`(() => { const el = document.getElementById('c-${folded[2]}'); slk.focusColumn(el.closest('.stream-in')); select(el); document.activeElement?.blur?.(); slk.keyline(); })()`);
await page.key('z');
check('z folds it again while the search stands', (await rows())[3] === `line c-${folded[2]}`, await rows());
s.push('channel', 'search-here');
await sleep(300);
check('and a redraw with the same search leaves it folded', (await rows())[3] === `line c-${folded[2]}`, await rows());

state.search = { ts: folded[0], index: 1 };
s.push('search-here');
await until(async () => (await rows())[1]?.startsWith('whole'));
got = await rows();
check('a step to another folded message shows that one whole', got[1] === `whole c-${folded[0]}` && got[3] === `line c-${folded[2]}`, got);

check('nothing was sent to slk', !s.posts.length, s.posts);
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=thread
