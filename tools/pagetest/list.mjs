// The channel list: its rows and sections as internal/gui renders them
// (fixture/list), its keys, folds and hiding. Run on lib.mjs's stub and
// headless Chrome; every person and message is invented.
//
//   node tools/pagetest/list.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import path from 'node:path';
import { lookOf, stub, browser, check, done, sleep, esc, fixture } from './lib.mjs';

const fixtures = fixture('list');
let listFile = 'list-c1.html';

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
    return `<div data-team="${state.team}" data-thread="${esc(state.channel + '/' + state.ts)}" data-draft="${esc(state.draft)}" data-blocked="${esc(state.blocked)}" data-also="Also send to #${esc(state.chan)}"></div>`;
  },
  list() {
    return listFile ? fs.readFileSync(path.join(fixtures, listFile), 'utf8') : '';
  },
  outcomes() {
    return '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>';
  },
};
// push moves the named parts' versions and tells every page.
function push(...names) {
  slk.push(...names);
}
const served = ['head', 'thread', 'box', 'outcomes', 'list'];

const slk = await stub({
  part: (n) => parts[n]?.(),
  action: (body, res, req) => {
    posts.push({ origin: req.headers.origin, type: req.headers['content-type'], body });
    const a = answer;
    setTimeout(() => { res.statusCode = a.status; res.end(a.body); }, a.delay);
  },
  versions, parts: served, gets,
  answersMovers: true, // the check answers each open-conversation in its outcomes, as slk would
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
await cdp('Page.navigate', { url: pageURL });
await sleep(1000);

// ---------- the list ----------
const L = () => js(`(() => {
  const rows = [...document.querySelectorAll('#list .lrow')];
  const shown = (el) => el.getClientRects().length > 0;
  return {
    width: document.getElementById('list').offsetWidth,
    display: getComputedStyle(document.getElementById('list')).display,
    col: document.getElementById('col-main').offsetWidth,
    ws: document.querySelector('#list .ws')?.textContent,
    sections: [...document.querySelectorAll('#list .lhead')].map((h) => h.textContent + (h.parentElement.classList.contains('folded') ? ' (folded)' : '')),
    shown: rows.filter(shown).map((r) => r.dataset.id),
    open: document.querySelector('#list .lrow[aria-current]')?.dataset.id,
    kb: document.querySelector('#list .kb') ? (document.querySelector('#list .kb').dataset.id || 'h:' + document.querySelector('#list .kb').parentElement.dataset.key) : '',
    keys: document.getElementById('frame').classList.contains('list-keys'),
    rowH: rows[0]?.offsetHeight,
    note: document.querySelector('#list .ls-note')?.textContent || '',
    // The pinned sidebar beside the list (the t3 look, lib.mjs's stub
    // serving a day of pinned threads): under 900 px it gives its room
    // to the list, and takes it while the list is hidden.
    pinned: document.getElementById('pinned').offsetWidth,
  };
})()`);

await size(760, 900);
await cdp('Page.navigate', { url: pageURL });
await sleep(1000);

// P1.5: under 900 px the t3 look's Slack view shows the pinned sidebar
// and one column, the keyboard's (spec 8; picker.mjs and pinned.mjs check
// it), and under 1180 px with a thread open it shows two columns round the
// keyboard, so there the list's own checks run at 1280 px, where Slack's
// list (208 px, as in the mock) shows beside the thread whatever column
// the keyboard is in.
const t3 = (await lookOf(tab)).look === 't3';
const W = t3 ? 1280 : 760;
if (t3) await size(W, 900);

let l = await L();
if (t3) check(`${W}: Slack's list is 208px beside the conversation`, l.display !== 'none' && l.width === 208 && l.col === W - 208 - l.pinned, l);
else check('760: the list is 200px beside one 560px column', l.display !== 'none' && l.width === 200 && l.col === 560, l);
check('the list is titled with the workspace and has slk\'s sections in slk\'s order', l.ws === 'Tidewater Bikes' && JSON.stringify(l.sections) === JSON.stringify(['Starred2', 'Channels1', 'Direct messages1', 'Apps2 (folded)']), l);
check('a section slk collapses starts folded: its rows hidden, its header with a dot and the number of unread conversations', !l.shown.includes('A1') && l.shown.length === 13, l);
check('rows are 30px and the open conversation is marked', l.rowH === 30 && l.open === 'C1', l);
check('at rest the keyboard is on the messages', !l.keys && l.kb === '', l);
await shot(`${W}-list.png`);

// A click on a section header folds it and asks slk nothing.
await click('#list .lsec[data-key="S2"] > .lhead');
await settle();
l = await L();
check('a click on a header folds its section: rows go, the count stays on the header', l.sections[1] === 'Channels1 (folded)' && !l.shown.includes('C4') && posts.length === 0, { l, posts });
check('... and the keyboard is in the list, on that header', l.keys && l.kb === 'h:S2', l);
await click('#list .lsec[data-key="S2"] > .lhead');
await settle();
check('a second click opens it again', !(await L()).sections[1].includes('folded'), await L());

// The fold is the page's own and survives a swap of the list.
await click('#list .lsec[data-key="S4"] > .lhead');
push('list');
await settle();
l = await L();
check('a fold the page made survives a swap of the list', l.sections[3] === 'Apps2' && l.shown.includes('A1'), l);

// ---------- the keyboard ----------
await click('#m-3\\.0 .body p');
await settle();
check('a click on a message takes the keyboard out of the list', !(await L()).keys, await L());
await key('h');
l = await L();
check('h moves the keyboard into the list, onto the row it was last on there, as slk\'s sidebar keeps its cursor', l.keys && l.kb === 'h:S4', l);
// How many of the list's hints fit at 760 in the slk look's type: on a
// header the line keeps four; on a row five, and Hide list is the one
// left out. At 1280 in the t3 look (P1.5) all six fit.
const fit = t3 ? 6 : 4;
const rowFit = t3 ? 6 : 5;
check(`on a header Enter is named for folding; at ${W} the line keeps its first ${fit} hints`, JSON.stringify(await keyline()) === JSON.stringify(['jk Move', '↵ Fold section', 'l Columns', 'Ctrl+P Jump', '/ Filter', 'Ctrl+B Hide list'].slice(0, fit)), await keyline());
await key('g');
await key('g');
await key('j');
check('on a row the list\'s keys show on the key line', JSON.stringify(await keyline()) === JSON.stringify(['jk Move', '↵ Open', 'l Columns', 'Ctrl+P Jump', '/ Filter', 'Ctrl+B Hide list'].slice(0, rowFit)), await keyline());
let s = await sel();
check('the selected message keeps its fill and loses its bar while the keyboard is in the list', s.ids[0] === 'm-3.0' && s.act[0] && (await js(`getComputedStyle(document.querySelector('.msg.sel'), '::after').display`)) === 'none', s);
await key('j');
await key('j');
l = await L();
check('j moves down the list, and the message selection stays', l.kb === 'C3' && (await sel()).ids[0] === 'm-3.0', { l, s: await sel() });
await key('j');
check('j moves onto the next section\'s header', (await L()).kb === 'h:S2', await L());
await key('Enter');
l = await L();
check('Enter on a header folds it', l.sections[1] === 'Channels1 (folded)', l);
await key('Enter');
await key('k');
await key('k');
await key('ArrowUp');
check('k and the up arrow move up', (await L()).kb === 'C1', await L());
await key('G');
check('G goes to the last row', (await L()).kb === 'A3', await L());
await key('g');
await key('g');
check('g g goes to the top', (await L()).kb === 'h:S1', await L());
await key(' ');
check('Space on a header folds it, as in slk', (await L()).sections[0] === 'Starred2 (folded)', await L());
await key(' ');
await shot(`${W}-list-keys.png`);
check('moving in the list sent slk nothing', posts.length === 0, posts);

// Enter on a row asks slk to open it.
await key('j');
await key('j');
await key('Enter');
await settle();
let p = posts.at(-1);
check('Enter on a row posts open-conversation naming the workspace and the conversation, as JSON', p?.body.type === 'open-conversation' && p.body.team === 'T1' && p.body.channel === 'C2' && p.body.thread === '' && p.type === 'application/json', p);
// slk opens it, and says the request is done in the same update: the
// list's open row follows.
listFile = 'list-c4.html';
state.outcomes.push([p.body.id, 'done']);
push('list', 'outcomes');
await settle();
check('the open row follows slk', (await L()).open === 'C4', await L());

// A click on a row asks slk to open it, and moves the keyboard there.
await key('l');
check('l takes the keyboard back to the messages', !(await L()).keys && (await sel()).act[0], { l: await L(), s: await sel() });
await click('#list .lrow[data-id="D1"]');
await settle();
p = posts.at(-1);
check('a click on a row posts open-conversation for it', p?.body.type === 'open-conversation' && p.body.channel === 'D1' && p.body.team === 'T1', p);
check('... and the keyboard is on that row', (await L()).kb === 'D1' && (await L()).keys, await L());

// A refusal shows under the list.
state.outcomes.push([p.body.id, 'refused', 'slk is writing a message in the terminal. Send it or press Esc there first.']);
push('outcomes');
await settle();
check('a refusal says why under the list', (await L()).note === 'slk is writing a message in the terminal. Send it or press Esc there first.', await L());
await shot(`${W}-list-refused.png`);
// The request would have moved the keys, but slk refused it in its own
// commit with its place as it was: the keys stay in the list (page.js,
// settles).
check('... and, slk\'s place as it was, holds nothing', !(await tab.js('slk.holding()')), await keyline());
answer = { status: 503, body: 'slk is busy. Try again in a moment.', delay: 0 };
await key('Enter');
await settle();
check('a refused POST says why under the list', (await L()).note === 'slk is busy. Try again in a moment.', await L());
// In place (slk's place as it was), a refusal holds nothing: the list
// says why, and his next key acts (design version 3, W5).
check('... and, in place, holds nothing', !(await tab.js('slk.holding()')) && (await keyline())[0] === 'jk Move', await keyline());
await tab.endHold();
answer = { status: 202, body: '', delay: 0 };

// A message's keys do nothing in the list: i does not write there.
await key('i');
check('i in the list does nothing: the box stays empty and unfocused, the keyboard stays in the list', !(await boxState()).focused && (await L()).keys, { b: await boxState(), l: await L() });
await key('l');
await key('i');
check('i in the messages puts the cursor in the box', (await boxState()).focused && !(await L()).keys, { b: await boxState(), l: await L() });
await key('h');
check('h in the box types h', (await boxState()).value === 'h', await boxState());
await js(`box.value = ''; box.dispatchEvent(new Event('input'))`);
await key('Escape');

// Ctrl+B hides and shows the list; the keyboard leaves a hidden list.
await key('h');
check('h moves the keyboard into the list again', (await L()).keys, await L());
await key('b', { ctrl: true });
await settle();
l = await L();
check('Ctrl+B hides the list and the column (or the pinned sidebar beside it) takes its place; the keyboard leaves it', l.display === 'none' && l.col === W - l.pinned && !l.keys, l);
await key('h');
check('h does nothing while the list is hidden', !(await L()).keys, await L());
await key('b', { ctrl: true });
// h took the keyboard into the pinned sidebar, which keeps the room
// while the keyboard is in it: Esc gives it back.
if (await js('slk.pinnedList.active()')) await key('Escape');
check('Ctrl+B shows it again', (await L()).display !== 'none', await L());

// ---------- an empty list part ----------
listFile = '';
push('list');
await settle();
check('with no list part the slot takes no space', (await L()).display === 'none', await L());
listFile = 'list-c4.html';
push('list');
await settle();

// ---------- 1440 ----------
await size(1440, 900);
await click('#m-3\\.0 .body p');
await key('h');
await key('j');
await mouse(5, 300, false);
await settle();
l = await L();
// P1.5: Slack's list is 208 px in the t3 look, as in the mock.
const listW = { slk: 232, t3: 208 }[(await lookOf(tab)).look];
check(`1440: the list is ${listW}px (beside the pinned sidebar)`, l.width === listW && l.col === 1440 - listW - l.pinned, l);
await shot('1440-list-keys.png');

console.log(consoleLines.length ? consoleLines.join('\n') : 'no console errors');
done();
