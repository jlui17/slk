// A reload of the tab opens the view slk says is open (internal/gui's
// firstview.go; docs/fork.md, "Pinned threads"), in the t3 look at 1440
// px: with a pinned thread open the frame is born in the thread view,
// before any script runs, so the thread and its Claude Code session are
// on screen with the keys working, where the page came back in plain
// Slack beside a thread it did not show whole. With no pinned thread
// open it is born in plain Slack, as before. A thread the sidebar lists
// without a pin (docs/fork.md, "Open threads show in the sidebar") is
// open as a pinned one is. The parts are fixture/session's "asleep" and
// fixture/unpinned's "listed". Every name is invented.
//
//   node tools/pagetest/reload-view.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { lookOf, stub, browser, check, done, sleep, fixture } from './lib.mjs';

const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const fx = (n) => read('session', 'asleep', `${n}.html`);
const OPEN = quiet('thread-state').match(/data-thread="([^"]*)"/)[1];
const listed = (n) => read('unpinned', 'listed', `${n}.html`);
if (listed('thread-state').match(/data-thread="([^"]*)"/)[1] !== OPEN) throw new Error('fixture/unpinned: listed is not the thread of fixture/threadstate/quiet');
const state = { open: true, listed: false };
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel-box'].map((n) => [n, () => read('merged', 'thread', `${n}.html`)])),
  ...Object.fromEntries(['head', 'thread', 'box'].map((n) => [n, () => (state.listed ? listed(n) : quiet(n))])),
  pinned: () => (state.listed ? listed('pinned') : state.open ? fx('pinned') : fx('pinned').replace(/(class="pn"[^>]* data-open=")[^"]*"/, '$1"')),
  'thread-state': () => (state.listed ? listed('thread-state') : fx('thread-state')),
  session: () => (state.listed ? '' : fx('session')),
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
const page = await browser({ width: 1440, height: 900 });
const { js } = page;
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
// born is the frame's view in the markup the stub served, before any
// script ran; drawn is what shows once the parts are in.
const born = async () => (await (await fetch(s.url)).text()).match(/id="frame" data-view="([^"]*)"/)?.[1];
const drawn = () => js(`(() => { const shows = (q) => !!document.querySelector(q)?.getClientRects().length; const box = document.getElementById('session-box');
  return { view: document.getElementById('frame').dataset.view, thread: document.querySelector('#thread > .msgs')?.dataset.thread ?? '', threadShows: shows('#thread > .msgs'), sidebar: shows('#pinned .pn-row'), list: shows('#list'),
    chan: shows('#col-chan'), session: shows('#session .sp-head'), word: document.querySelector('#session .sp-head .st')?.textContent.trim() ?? '', boxReady: !!box && !box.disabled && !!box.getClientRects().length,
    keys: slk.session.active(), title: document.title }; })()`);

await page.open(s.url);
const { look } = await lookOf(page);
if (look !== 't3') {
  check('the slk look has no views', (await js("document.getElementById('frame').dataset.view ?? ''")) !== 'thread');
  done();
}
await until(() => js(`(document.querySelector('#thread > .msgs')?.dataset.thread ?? '') === ${JSON.stringify(OPEN)} && !!document.querySelector('#session .sp')`));
await sleep(300);
let d = await drawn();
check('a pinned thread is open: the page is born in the thread view, and shows the thread, the sidebar and its session with the box ready, not the channel list or the conversation',
  (await born()) === 'thread' && d.view === 'thread' && d.thread === OPEN && d.threadShows && d.sidebar && !d.list && !d.chan && d.session && d.word === 'Following' && d.boxReady, { born: await born(), ...d });
await page.shot('reload-view-thread.png');
// The keys work as in a view the reader opened: l goes into the panel, i
// to its box, Esc back; the sidebar's Slack row leaves the view.
const from = s.posts.length;
await page.key('l');
await sleep(200);
const inPanel = (await drawn()).keys;
await page.key('i');
await page.type('Check the kiosk logs', { unseen: true });
await sleep(500);
await page.key('Enter');
await sleep(250);
const sent = s.posts.slice(from).filter((p) => p.type === 'send-to-session');
check('in the view the page was born in, l goes into the panel and his message is sent once', inPanel && sent.length === 1 && sent[0].text === 'Check the kiosk logs', { inPanel, sent });
await page.key('Escape');
await page.key('Escape');
await page.click('#pinned [data-nav="slack"]');
await sleep(300);
d = await drawn();
check('the Slack row leaves the thread view for plain Slack', d.view === 'slack' && d.list, d);

// A reload keeps to what slk says: the thread view again.
await page.open(s.url);
await until(() => js(`!!document.querySelector('#session .sp')`));
await sleep(300);
d = await drawn();
check('a reload opens the thread view again', d.view === 'thread' && d.threadShows && d.session && !d.list, d);

// No pinned thread open: plain Slack, as before.
state.open = false;
await page.open(s.url);
await until(() => js(`!!document.querySelector('#pinned .pn')`));
await sleep(300);
d = await drawn();
check('no pinned thread is open: the page is born in plain Slack', (await born()) === 'slack' && d.view === 'slack' && d.list, { born: await born(), ...d });
await page.shot('reload-view-slack.png');

// A thread listed without a pin is open: the thread view, on its row.
Object.assign(state, { open: true, listed: true });
await page.open(s.url);
await until(() => js(`!!document.querySelector('#pinned .pn-unpinned .pn-row')`));
await sleep(300);
d = await drawn();
const row = await js(`(() => { const r = document.querySelector('#pinned .pn-unpinned .pn-row'); return { key: r.dataset.key, marked: r.getAttribute('aria-current') === 'true' }; })()`);
check('a thread listed without a pin is open: the page is born in the thread view, on the thread, with its row under "Not pinned" marked',
  (await born()) === 'thread' && d.view === 'thread' && d.thread === OPEN && d.threadShows && d.sidebar && !d.list && !d.chan && row.key === OPEN && row.marked, { born: await born(), ...d, row });
await page.shot('reload-view-listed.png');

done();
// page-test: gate areas=session
