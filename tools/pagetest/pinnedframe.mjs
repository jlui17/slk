// The frame of pinned threads (look-t3-pinned.css and .js): the frame is
// born in the Slack view (index.html), the empty #pinned slot takes no
// room in either look, and in the t3 look the
// frame's data-view puts the pinned sidebar at the left and shows the
// slots its view names; the slk look shows none of it. The view changes
// only inside the reader's act or with the token of a request the reader
// did nothing after (slk.pinned.view, slk.may). Run on lib.mjs's
// stub with fixture/scenes/thread (the list, a conversation and its
// thread) and headless Chrome; every person and message is invented.
//
//   node tools/pagetest/pinnedframe.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import path from 'node:path';
import { lookOf, stub, browser, check, done, sleep, fixture } from './lib.mjs';

const FIX = fixture('scenes', 'thread');
const part = (name) => {
  const f = path.join(FIX, `${name}.html`);
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
};
const versions = {};
const streams = new Set();
for (const n of ['head', 'thread', 'box', 'outcomes', 'list', 'channel-head', 'channel', 'channel-box']) versions[n] = 1;
// The first commit carries every part, as slk's first does.
const slk = await stub({ part, versions, parts: Object.keys(versions), streams, action: (b, res) => { res.statusCode = 202; res.end(); } });

const tab = await browser({ width: 1440, height: 900 });
const { js, size, asReader, scriptErrors } = tab;
await size(1440, 900);
await tab.open(slk.url);
await tab.seen();
const { look } = await lookOf(tab);

// boxes is where each slot of the frame is drawn: its left edge and
// width, or null when it is not drawn.
const boxes = () => js(`(() => {
  const at = (id) => { const e = document.getElementById(id); const r = e.getBoundingClientRect(); return getComputedStyle(e).display === 'none' ? null : [Math.round(r.left), Math.round(r.width)]; };
  return { view: document.getElementById('frame').dataset.view ?? null, pinned: at('pinned'), list: at('list'), chan: at('col-chan'), main: at('col-main'), keyline: at('keyline') };
})()`);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const before = await boxes();
check(`${look}: the empty #pinned slot takes no room and the frame is born in the Slack view`,
  before.pinned === null && before.view === 'slack' && before.list?.[0] === 0 && before.chan && before.main, before);
const keys = await js('slk.pinned && Object.values(slk.pinned.keys)');
check(`${look}: the design's keys are one table of distinct single keys`,
  Array.isArray(keys) && keys.length === 9 && new Set(keys).size === 9 && keys.every((k) => k.length === 1), keys);

// What pinned.js will put in the slot.
await js(`(() => { const n = document.createElement('nav'); n.textContent = 'Pinned'; n.style.width = '256px'; document.getElementById('pinned').append(n); })()`);

// A script outside the reader's act changes nothing, nor does a token
// taken outside one.
const outside = await js(`[slk.pinned.view('thread'), slk.pinned.view('thread', slk.late('pinned-frame-outside').ask()), document.getElementById('frame').dataset.view ?? null]`);
check(`${look}: outside the reader's act, with no token or one taken outside an act, the view stays`, outside[0] === false && outside[1] === false && outside[2] === 'slack', outside);

// The reader's act changes it.
const inAct = await asReader(`slk.pinned.view('thread')`);
await sleep(100);
const thread = await boxes();
check(`${look}: inside the reader's act the view changes`, inAct === true && thread.view === 'thread', { inAct, thread });
const unknown = await asReader(`[slk.pinned.view('inbox'), document.getElementById('frame').dataset.view]`);
check(`${look}: a view that is not one of the frame's (slk.pinned.views) changes nothing`, unknown[0] === false && unknown[1] === 'thread', unknown);

// The token of a request asked in an act changes it while the reader does
// nothing after it, and no more once the reader acts.
await asReader(`(window.pinnedAsk = slk.late('pinned-frame-asked').ask(), true)`);
const answered = await js(`slk.pinned.view('slack', window.pinnedAsk)`);
await sleep(100);
const slack = await boxes();
await asReader('true');
const stale = await js(`[slk.pinned.view('pick', window.pinnedAsk), document.getElementById('frame').dataset.view]`);
check(`${look}: slk's answer with the request's token changes the view while the reader did nothing since, and not after the reader acted`,
  answered === true && slack.view === 'slack' && stale[0] === false && stale[1] === 'slack', { answered, view: slack.view, stale });

await asReader(`(slk.pinned.view('slack'), document.getElementById('pinned').replaceChildren())`);
await sleep(100);
const after = await boxes();

if (look === 't3') {
  const w = thread.pinned?.[1];
  check('t3, thread: the pinned sidebar at the left; no channel list and no conversation; the thread and the key line right of it',
    thread.pinned?.[0] === 0 && w === 256 && thread.list === null && thread.chan === null && thread.main?.[0] === w && thread.keyline?.[0] === w, thread);
  check('t3, slack: the pinned sidebar, then the channel list, then the conversation and its thread',
    slack.pinned?.[0] === 0 && slack.list?.[0] === w && slack.chan?.[0] > w && slack.main?.[0] > slack.chan[0], slack);
} else {
  check('slk: the slot shows nothing and a view changes nothing, even with the slot filled',
    same({ ...thread, view: 'slack' }, before) && same(slack, before), { before, thread, slack });
}
check(`${look}: back in the Slack view with the slot empty again, the frame is as it was at load`, same(after, before), { before, after });

check('no script errors', !scriptErrors().length, scriptErrors());
done();
// page-test: areas=sidebar,look
