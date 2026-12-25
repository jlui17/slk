// The thread column: the frame at 760px, selection with keys and the
// mouse, the hover bar, the key line, and the reply box sending, failing
// and keeping its text. Run on lib.mjs's stub and headless Chrome; every
// person and message is invented.
//
//   node tools/pagetest/frame.mjs   (tools/page-test.sh runs every check)
import { lookOf, stub, browser, check, done, sleep, esc } from './lib.mjs';

// ---------- the stub slk ----------
const state = {
  team: 'T1', channel: 'C1', ts: '1.0', chan: 'design-review', draft: '', blocked: '', open: true, self: 'U2',
  msgs: [
    ['1.0', 'U1', 'Nadia Brook', '9:41', 'AM', '<p>The new onboarding screens are in the review file. <strong>Can someone check the copy</strong> before Friday?</p>'],
    ['2.0', 'U3', 'Owen Pike', '9:58', 'AM', '<p>I can take the header copy. The second screen still says <code>signup_v2</code> in one place.</p>'],
    ['3.0', 'U2', 'Rafa Linde', '10:12', 'AM', '<p>I turned the flag on for the test group and replayed yesterday\'s run. <strong>All 14 sign-ups went through.</strong></p><div class="reacts"><span class="react" title=":tada:"><span class="emoji">🎉</span>2</span></div>'],
    ['4.0', 'U4', 'Ines Kato', '2:30', 'PM', '<p>Thank you. Then we can turn it on for everyone on Monday. Any objection?</p><div class="reacts"><span class="react mine" title=":white_check_mark:"><span class="emoji">✅</span>1<span class="you">you</span></span></div>'],
    ['5.0', 'U3', 'Owen Pike', '2:41', 'PM', '<p>None from me. I\'ll write the rollout note.</p>'],
  ],
  outcomes: [], // [id, state, reason]
};
const versions = {};
const gets = {}; // part -> count
const posts = [];
let answer = { status: 202, body: '', delay: 0 };

function msgHTML([ts, uid, who, t, ap, body], cont) {
  const pending = ts.startsWith('local:');
  const cls = ['msg', cont && 'cont', uid === state.self && 'own', pending && 'pending'].filter(Boolean).join(' ');
  const when = pending ? '<span class="time sending">Sending</span>' : `<time class="time" title="Today at ${t} ${ap}">${t}${cont ? '' : `<span class="ampm">${ap}</span>`}</time>`;
  return `<article class="${cls}" id="m-${esc(ts)}">${when}<div class="main">${cont ? '' : `<div class="who"><span class="name">${esc(who)}</span></div>`}<div class="body">${body}</div></div></article>`;
}
const parts = {
  head() {
    if (!state.open) return '<div class="head-in" data-title="slk"><span class="chan">slk</span></div>';
    const n = state.msgs.length - 1;
    return `<div class="head-in" data-title="Thread in #${esc(state.chan)}"><span class="where">#${esc(state.chan)}</span><span class="chan">Thread from ${esc(state.msgs[0][2])}</span><span class="count">${n === 1 ? '1 reply' : `${n} replies`}</span></div>`;
  },
  thread() {
    if (!state.open) return '<div class="msgs" data-team="" data-thread=""><p class="empty">No thread is open in slk. Open one and it shows here.</p></div>';
    return `<div class="msgs" data-team="${state.team}" data-thread="${esc(state.channel + '/' + state.ts)}"><div class="day" id="d-1.0">Today</div>` + state.msgs.map((m, i) => msgHTML(m, i > 1 && state.msgs[i - 1][1] === m[1])).join('') + '</div>';
  },
  box() {
    if (!state.open) return '<div data-thread=""></div>';
    return `<div data-team="${state.team}" data-thread="${esc(state.channel + '/' + state.ts)}" data-draft="${esc(state.draft)}" data-blocked="${esc(state.blocked)}" data-also="Also send to #${esc(state.chan)}" data-also-key="Send to channel too"></div>`;
  },
  outcomes() {
    return '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>';
  },
};
// push moves the named parts' versions and tells every page.
function push(...names) {
  slk.push(...names);
}
const served = ['head', 'thread', 'box', 'outcomes'];

const slk = await stub({
  part: (n) => parts[n]?.(),
  action: (body, res, req) => {
    posts.push({ origin: req.headers.origin, type: req.headers['content-type'], body });
    const a = answer;
    setTimeout(() => { res.statusCode = a.status; res.end(a.body); }, a.delay);
  },
  versions, parts: served, gets,
  rows: ['poke'], // the stand-in action below
});
const pageURL = slk.url;

// ---------- headless Chrome over the DevTools protocol ----------
const tab = await browser({ width: 760, height: 900 });
const { cdp, js, type, mouse, shot, size, consoleLines } = tab;
const key = tab.key;
const click = (sel) => tab.click(sel);
const sel = () => js(`(() => { const s = [...document.querySelectorAll('.msg.sel')]; return { ids: s.map((e) => e.id), act: s.map((e) => e.classList.contains('act')), bar: s.map((e) => [...e.querySelectorAll(':scope > .acts button')].map((b) => b.dataset.action)) }; })()`);
// A hint as text: its key caps run together ("jk Move").
const keyline = () => js(`[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))`);
const boxState = () => js('({ value: box.value, focused: document.activeElement === box, start: box.selectionStart, end: box.selectionEnd, note: document.getElementById("box-note").textContent, readOnly: box.readOnly, hidden: compose.hidden, shell: document.getElementById("box-shell").className })');
async function settle() { await sleep(250); }
// size sets the viewport, then has the browser draw a frame, which is
// when it tells the page of the new size.


await size(760, 900);
await tab.open(pageURL);
await tab.seen();

// ---------- the frame ----------
const m = await js(`({
  head: document.getElementById('head').offsetHeight,
  keyline: document.getElementById('keyline').offsetHeight,
  box: document.getElementById('box-shell').offsetHeight,
  list: getComputedStyle(document.getElementById('list')).display,
  side: getComputedStyle(document.getElementById('col-side')).display,
  col: document.getElementById('col-main').offsetWidth,
  text: document.querySelector('.msg .body').offsetWidth,
  title: document.title,
  head_text: document.getElementById('head').textContent,
  pinned: document.getElementById('pinned').offsetWidth,
  pinnedTitle: document.querySelector('#pinned .pn')?.dataset.titleSlack,
  pad: parseFloat(getComputedStyle(document.querySelector('.msg').closest('.colbody')).getPropertyValue('--pad')),
})`);
// The pinned sidebar (the t3 look, lib.mjs's stub serves a day of pinned
// threads) takes its width from the window: the column gets the rest,
// the text the column less its padding up to the measure, and the page
// is titled by the sidebar's rule (slk's pinned.TabTitle). The key line
// is as much narrower: it shows the first hints that fit, at least those
// a check names, and h l Columns, the sidebar being a column to go to.
const side = m.pinned > 0;
const pinnedTitles = (await lookOf(tab)).look === 't3';
const lineStarts = async (want, atLeast) => {
  const got = await keyline();
  return got.length >= atLeast && JSON.stringify(got) === JSON.stringify(want.slice(0, got.length));
};
// Each look's own sizes: header, key line, resting box, text column.
const sizes = { slk: { head: 61, keyline: 32, box: 46, text: 560 }, t3: { head: 52, keyline: 30, box: 44, text: 696 } }[(await lookOf(tab)).look];
check(`760: header ${sizes.head}px, key line ${sizes.keyline}px, resting box ${sizes.box}px`, m.head === sizes.head && m.keyline === sizes.keyline && m.box === sizes.box, m);
check(`760: the empty list slot and second column take no space; one column 760px wide (less the pinned sidebar), text ${sizes.text}px (or the narrower column's)`, m.list === 'none' && m.side === 'none' && m.col === 760 - m.pinned && m.text === (side ? Math.min(sizes.text, m.col - 2 * m.pad) : sizes.text), m);
check('the header names the channel, whose thread it is, and the count', m.head_text === '#design-reviewThread from Nadia Brook4 replies' && m.title === (pinnedTitles ? m.pinnedTitle : 'Thread in #design-review'), m);
// P1.5: beside the pinned sidebar n opens New thread from anywhere; the
// key line names it after a message's own keys (picker.js).
const withNew = (line, before) => [...line.slice(0, line.indexOf(before)), 'n New thread', ...line.slice(line.indexOf(before))];
// "Ctrl+K Actions" and "? All keys" end the line at every width: at 760
// beside the sidebar the hints after the fourth give way to them.
check('at rest the key line offers j k Move then i Reply, and : Commands last while it has room', side ? await lineStarts(['jk Move', 'i Reply', 'n New thread', 'hl Columns', ': Commands'], 4) : JSON.stringify(await keyline()) === JSON.stringify(['jk Move', 'i Reply', ': Commands']), await keyline());
check('nothing is selected at first', (await sel()).ids.length === 0, await sel());
await shot('760-rest.png');
await tab.key('/');
check('/ in the thread column does nothing, as in slk: no search, no filter, no layer', !(await js("!!document.querySelector('.search-in')?.getClientRects().length || !!slk.top() || slk.list.active()")), await js("slk.top()?.name"));

// ---------- the selection ----------
await key('k');
let s = await sel();
check('k with nothing selected selects the newest message, with the bar at its left', s.ids[0] === 'm-5.0' && s.act[0], s);
check('its buttons hold React, Reply', JSON.stringify(s.bar[0]) === '["react","reply","copy","more"]', s);
// At 760 the line drops its last hints, : Commands first, until the rest fit.
// How many hints fit in the key line at 760 in each look's type: the t3
// look's has room for one more each time.
const look = (await lookOf(tab)).look;
const fits = (slk) => (look === 't3' ? slk + 1 : slk);
const selectedLine = ['jk Move', 'r React', 'i Reply', 'M More', 'U Mark unread', 'Y Copy link', 'K Profile', ': Commands'];
check('selected: the key line offers j k Move then r React, i Reply', side ? await lineStarts(withNew(selectedLine, 'U Mark unread'), 3) : JSON.stringify(await keyline()) === JSON.stringify(selectedLine.slice(0, fits(7))), await keyline());
await key('k');
await key('k');
check('k moves up', (await sel()).ids[0] === 'm-3.0', await sel());
await key('j');
check('j moves down', (await sel()).ids[0] === 'm-4.0', await sel());
await key('ArrowUp');
check('the up arrow moves up, as in slk', (await sel()).ids[0] === 'm-3.0', await sel());
await key('g');
await key('g');
check('g g goes to the first message', (await sel()).ids[0] === 'm-1.0', await sel());
await key('G');
check('G goes to the last', (await sel()).ids[0] === 'm-5.0', await sel());
await key('g');
await key('k');
check('g then k drops the chord and moves up, as in slk', (await sel()).ids[0] === 'm-4.0', await sel());
await click('#m-2\\.0 .body p');
await settle();
check('a click selects a message', (await sel()).ids[0] === 'm-2.0', await sel());
await mouse(5, 5, false);
await settle();
await shot('760-selected.png');

// The selection belongs to the page: nothing was sent to slk.
check('moving the selection sends slk nothing', posts.length === 0, posts);

// It survives a swap of every part.
state.msgs.push(['6.0', 'U4', 'Ines Kato', '2:50', 'PM', '<p>Great, thanks both.</p>']);
push('thread', 'head');
await settle();
check('the selection survives a swap of the messages and the header', (await sel()).ids[0] === 'm-2.0' && (await sel()).act[0], await sel());
state.msgs[1][5] = '<p>I can take the header copy. Fixed the <code>signup_v2</code> string too.</p>';
push('thread');
await settle();
check('the selection survives an edit to the selected message itself', (await sel()).ids[0] === 'm-2.0' && (await sel()).bar[0]?.length === 4, await sel());
state.draft = 'x';
push('box', 'outcomes');
await settle();
state.draft = '';
push('box');
await settle();
check('the selection survives swaps of the box and outcomes parts', (await sel()).ids[0] === 'm-2.0', await sel());

// ---------- writing ----------
await key('i');
let b = await boxState();
check('i puts the cursor in the box', b.focused, b);
s = await sel();
check('while writing, the selection keeps its fill and loses its bar', s.ids[0] === 'm-2.0' && !s.act[0], s);
const writingLine = ['↵ Send', 'Shift+↵ New line', 'Esc Stop writing', '@ Mention', ': Emoji', 'Alt+↵ Send to channel too'];
check('writing: the key line offers Send, New line, Stop writing, then Mention and Emoji while it has room', side ? await lineStarts(writingLine, 3) : JSON.stringify(await keyline()) === JSON.stringify(writingLine.slice(0, fits(5))), await keyline());
await type('Looks good to me');
await key('j');
await key('k');
b = await boxState();
check('j and k type into the box and move nothing', b.value === 'Looks good to mejk' && (await sel()).ids[0] === 'm-2.0', { b, s: await sel() });
await js('box.setSelectionRange(5, 9)');
for (const parts of [['thread', 'head'], ['box'], ['outcomes'], ['thread', 'head', 'box', 'outcomes']]) {
  if (parts.includes('thread')) state.msgs.push([`${7 + state.msgs.length}.0`, 'U3', 'Owen Pike', '3:00', 'PM', '<p>Another one.</p>']);
  push(...parts);
  await settle();
  b = await boxState();
  check(`the box keeps its text, caret and cursor across a swap of ${parts.join(', ')}`, b.value === 'Looks good to mejk' && b.focused && b.start === 5 && b.end === 9, b);
}
await js('box.setSelectionRange(box.value.length, box.value.length)');
await key('Escape');
await js(`box.value = 'Looks good to me'; box.dispatchEvent(new Event('input'))`);
await key('i');
await shot('760-writing.png');
await key('Escape');
check('Esc stops writing and the bar comes back', (await sel()).act[0] && !(await boxState()).focused, await sel());

// The bar's Reply button puts the cursor in the box.
await click('#m-2\\.0 > .acts button[data-action=reply]');
await settle();
check('the bar\'s Reply puts the cursor in the box', (await boxState()).focused, await boxState());
await key('Escape');

// ---------- sending still works ----------
await js(`box.value = ''; box.dispatchEvent(new Event('input'))`);
await key('i');
await type('Ship it');
answer = { status: 202, body: '', delay: 0 };
await key('Enter');
await settle();
// The box shows his reply at once and asks slk how its words will read
// (draft-preview, box.js) when slk has not drawn them yet. That ask, to
// the reply's own thread and with its words, is no act of his: the
// reply is the last post but it. An ask to another place or with other
// words is the last post, and fails the row.
const asked = posts.at(-1)?.body.type === 'draft-preview' && posts.at(-2)?.body.type === 'reply' && ['team', 'channel', 'thread', 'text'].every((k) => posts.at(-1).body[k] === posts.at(-2).body[k]);
const p0 = posts.at(asked ? -2 : -1);
check('Enter sends a reply naming the thread, as JSON', p0?.body.type === 'reply' && p0.body.team === 'T1' && p0.body.channel === 'C1' && p0.body.thread === '1.0' && p0.body.text === 'Ship it' && p0.type === 'application/json', p0);
state.msgs.push(['local:1', 'U2', 'Rafa Linde', '', '', '<p>Ship it</p>']);
state.outcomes.push([p0.body.id, 'pending']);
push('thread', 'head', 'outcomes');
await settle();
check('pending, the box empties', (await boxState()).value === '', await boxState());
state.msgs.pop();
state.outcomes.at(-1)[1] = 'failed';
state.outcomes.at(-1)[2] = 'Slack did not take the reply (channel_not_found).';
push('thread', 'head', 'outcomes');
await settle();
b = await boxState();
const notSent = await js(`({ msgs: document.querySelectorAll('#thread .unsent-msgs > .msg').length, said: (() => { const s = document.querySelector('#compose .box-said'); return s && !s.hidden ? s.querySelector('.note').textContent : null; })() })`);
check('failed, the text comes back into the box and the line over it says why', b.value === 'Ship it' && JSON.stringify(notSent) === JSON.stringify({ msgs: 0, said: 'Not sent. Slack did not take the reply (channel_not_found).' }), { b, notSent });
await key('Escape');
await js(`box.value = ''; box.dispatchEvent(new Event('input'))`);

// ---------- an action from the registry ----------
// A stand-in action that applies only to your own message, registered as
// a feature's own file would register it.
await js(`slk.action({ name: 'poke', label: 'Poke', key: 'P', order: 30, icon: '<circle cx="8" cy="8" r="4"/>', applies: (m) => !!m && m.own, run: (m) => slk.act({ name: 'poke', label: 'Poke' }, m) })`);
await click('#m-3\\.0 .body p');
await settle();
s = await sel();
check('on your own message the bar adds the action that applies only there', JSON.stringify(s.bar[0]) === '["react","reply","poke","edit","delete","copy","more"]', s);
const ownLine = ['jk Move', 'r React', 'i Reply', 'M More', 'P Poke', 'E Edit', 'D Delete', 'U Mark unread', 'Y Copy link'];
check('... and so does the key line', side ? await lineStarts(withNew(ownLine, 'U Mark unread'), 5) : JSON.stringify(await keyline()) === JSON.stringify(ownLine.slice(0, fits(8))), await keyline());
await shot('760-selected-own.png');
await mouse(5, 5, false); // the mouse's message has the bar while it is over one
await key('j');
check('on someone else\'s it does not', JSON.stringify((await sel()).bar[0]) === '["react","reply","copy","more"]' && !(await keyline()).includes('P Poke'), { s: await sel(), k: await keyline() });
await key('k');
await key('P');
await settle();
const pk = posts.at(-1);
check('its key posts it with the message as its target', pk?.body.type === 'poke' && pk.body.message === '3.0' && pk.body.thread === '1.0' && pk.body.team === 'T1', pk);
state.outcomes.push([pk.body.id, 'refused', 'That message is no longer in the thread, so nothing was sent.']);
push('outcomes');
await settle();
const noteText = () => js(`document.querySelector('#m-3\\\\.0 .main > .note')?.textContent || ''`);
check('a refusal shows under that message', (await noteText()) === 'That message is no longer in the thread, so nothing was sent.', await noteText());
push('thread');
await settle();
check('the note outlives a swap of the messages', (await noteText()).startsWith('That message'), await noteText());
await shot('760-refused-note.png');

// ---------- a swap fetches only what changed; a reconnect fetches each part once ----------
for (const k of Object.keys(gets)) gets[k] = 0;
push('outcomes');
await settle();
const sorted = (o) => JSON.stringify(Object.fromEntries(Object.entries(o).sort()));
check('a change to one part fetches that part only', sorted(gets) === sorted({ head: 0, thread: 0, box: 0, outcomes: 1, pinned: 0 }), gets);
for (const k of Object.keys(gets)) gets[k] = 0;
for (const res of slk.streams) res.destroy();
await sleep(1500);
check('a reconnect fetches every part once', sorted(gets) === sorted({ head: 1, thread: 1, box: 1, outcomes: 1, pinned: 1 }), gets);
check('... and the selection is still there', (await sel()).ids[0] === 'm-3.0', await sel());

// ---------- the key line follows the state ----------
await key('Escape');
await js(`document.activeElement.blur()`);
state.blocked = 'This conversation is read-only';
push('box');
await settle();
const blockedLine = ['jk Move', 'r React', 'M More', 'P Poke', 'E Edit', 'D Delete', 'U Mark unread', 'Y Copy link', 'K Profile'];
check('a conversation slk takes no message in: Reply leaves the key line and the bar', (side ? await lineStarts(withNew(blockedLine, 'U Mark unread'), 4) : JSON.stringify(await keyline()) === JSON.stringify(blockedLine.slice(0, fits(8)))) && JSON.stringify((await sel()).bar[0]) === '["react","poke","edit","delete","copy","more"]', { k: await keyline(), s: await sel() });
state.blocked = '';
state.open = false;
push('head', 'thread', 'box');
await settle();
await tab.endHold(); // slk closed the thread on its own: the reader goes on
check('no thread open: the key line offers only : Commands (and n New thread and h l Columns beside the pinned sidebar) and nothing is selected', JSON.stringify(await keyline()) === JSON.stringify(side ? ['n New thread', 'hl Columns', ': Commands'] : [': Commands']) && (await sel()).ids.length === 0, { k: await keyline(), s: await sel() });
state.open = true;
push('head', 'thread', 'box');
await settle();

// ---------- 1440 ----------
await size(1440, 900);
const w = await js(`({
  col: document.getElementById('col-main').offsetWidth,
  text: document.querySelector('.msg .body').offsetWidth,
  side: getComputedStyle(document.getElementById('col-side')).display,
  wide: document.getElementById('frame').classList.contains('wide'),
  boxLeft: Math.round(document.getElementById('box-shell').getBoundingClientRect().left),
  textLeft: Math.round(document.querySelector('.msg .body').getBoundingClientRect().left),
  pinned: document.getElementById('pinned').offsetWidth,
})`);
check(`1440: one column 1440px wide (less the pinned sidebar), text ${sizes.text}px, the empty second column takes no space`, w.col === 1440 - w.pinned && w.text === sizes.text && w.side === 'none' && w.wide, w);
check('the box starts at the text column\'s left edge', w.boxLeft === w.textLeft, w);
check('a thread closed and opened again shows no note from before', (await noteText()) === '', await noteText());
await js(`document.activeElement.blur()`);
await click('#m-3\\.0 .body p');
await mouse(5, 5, false);
await settle();
await shot('1440-selected-own.png');
await key('G');
await mouse(5, 5, false);
await settle();
await shot('1440-selected.png');
await key('i');
await type('Looks good to me. I\'ll post the rollout note in the channel on Monday.');
await settle();
// A screenshot draws a frame, which runs the page's ResizeObserver.
await shot('1440-writing.png');
const gap = await js(`(() => { const all = document.querySelectorAll('article.msg'); const st = document.getElementById('stream'); return { gap: Math.round(document.getElementById('compose').getBoundingClientRect().top - all[all.length - 1].querySelector('.body').getBoundingClientRect().bottom), top: st.scrollTop, client: st.clientHeight, height: st.scrollHeight, box: document.getElementById('box').offsetHeight }; })()`);
check('a reader at the newest message still sees it whole above a box grown to two lines', gap.gap >= 0, gap);
await key('Escape');
await js(`box.value = ''; box.dispatchEvent(new Event('input')); document.activeElement.blur()`);
state.outcomes = [];
await size(1440, 900);
await tab.reload();
await tab.seen();
await shot('1440-rest.png');
await size(760, 900);
await shot('760-rest-after.png');

// hover: the mouse's message gets the buttons too.
await size(760, 900);
const r4 = await js(`(() => { const r = document.querySelector('#m-4\\\\.0 .body').getBoundingClientRect(); return [r.left + 20, r.top + 5]; })()`);
await mouse(r4[0], r4[1], false);
await settle();
check('the message under the mouse gets the buttons, and it alone', JSON.stringify(await js(`[...document.querySelectorAll('.msg > .acts')].map((b) => b.parentElement.id)`)) === '["m-4.0"]', await js(`[...document.querySelectorAll('.msg > .acts')].map((b) => b.parentElement.id)`));
await mouse(5, 5, false);

// Two errors are the harness's own: the browser's favicon request (the
// real server has none either) and the stream the reconnect test cut.
const errors = consoleLines.filter((l) => !/404 \(Not Found\)/.test(l) && !/ERR_INCOMPLETE_CHUNKED_ENCODING/.test(l));
check('no script errors', errors.length === 0, consoleLines);
check('the only 404 is the favicon', consoleLines.filter((l) => /404/.test(l)).length <= 1, consoleLines);
done();
