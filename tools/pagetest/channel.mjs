// The channel column: its messages, its box, opening a thread from it,
// and loading older messages. Run on lib.mjs's stub and headless Chrome;
// every person and message is invented.
//
//   node tools/pagetest/channel.mjs   (tools/page-test.sh runs every check)
import { lookOf, stub, browser, check, done, sleep, esc } from './lib.mjs';

// ---------- the stub slk ----------
const TURN = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3v4.5a2 2 0 0 0 2 2h7M9.5 6.5l3 3-3 3"/></svg>';
// msgs: [ts, uid, who, time, ampm, bodyHTML, replies?] — as internal/gui renders them.
const state = {
  team: 'T1', channel: 'C1', chan: 'kiosk-app', topic: 'Releases, bugs and field reports for the rental kiosk app', self: 'U9',
  notice: '', chanDraft: '', chanBlocked: '', newTS: '20.0', more: true,
  chanMsgs: [
    ['10.0', 'U1', 'Ines Okafor', '9:41', 'AM', '<p>Kiosks at <strong>Dockside</strong> lose queued rentals when they are offline for more than ten minutes.</p>', { n: 7, last: '8:58 AM' }],
    ['11.0', 'U2', 'Rowan Ashby', '10:06', 'AM', '<p>Please try a card payment and a pass scan before Friday.</p><div class="reacts"><span class="react mine" title=":white_check_mark:"><span class="emoji">✅</span>3<span class="you">you</span></span></div>'],
    ['12.0', 'U3', 'Dockhand', '11:30', 'AM', '<p>Build <strong>4.8.2-rc1</strong> passed: 212 tests ran and none failed.</p>'],
    ['13.0', 'U2', 'Rowan Ashby', '11:42', 'AM', "<p>Thanks. I'll put rc1 on the Harbor Loop kiosks this afternoon.</p>"],
    ['19.0', 'U4', 'Tomás Varga', '8:40', 'AM', '<p>Morning. rc1 ran overnight on Harbor Loop with no restarts.</p>', null, 'Today'],
    ['20.0', 'U5', 'Mei-Lin Castell', '9:02', 'AM', '<p>The new map tiles are in. <span class="mention">@Rowan Ashby</span> can you check the Harbor Loop labels at small sizes?</p>', { n: 2, fresh: true, last: '9:14 AM' }],
    ['21.0', 'U6', 'Dario Whitlock', '9:20', 'AM', '<p>Field report from Pier 9: the screen dims after 30 seconds, even while a rider is paying. The spec says:</p><blockquote><p>The screen stays on while a payment is open.</p></blockquote>'],
    ['22.0', 'U6', 'Dario Whitlock', '9:21', 'AM', '<p>I can send a video if that helps.</p>'],
  ],
  open: false, ts: '10.0',
  threadMsgs: [
    ['10.0', 'U1', 'Ines Okafor', '9:41', 'AM', '<p>Kiosks at <strong>Dockside</strong> lose queued rentals when they are offline for more than ten minutes.</p>'],
    ['10.1', 'U2', 'Rowan Ashby', '9:58', 'AM', '<p>I can reproduce it. The queue is dropped when the app restarts.</p>'],
    ['10.2', 'U5', 'Mei-Lin Castell', '10:12', 'AM', '<p>Turning it on for Dockside alone is safe.</p>'],
    ['10.3', 'U9', 'Sam Reyes', '2:30', 'PM', "<p>I turned the flag on for Dockside and replayed yesterday's outage. <strong>All 14 queued rentals survived.</strong></p>"],
    ['10.4', 'U4', 'Tomás Varga', '8:58', 'AM', '<p>Then I think we can turn it on everywhere on Monday. Any objection?</p>'],
  ],
  draft: '', blocked: '',
  // back is what slk says the thread header's link goes back to.
  back: 'the channel',
  outcomes: [],
};
// YOU is the reader's name as slk puts it on a message of his, which
// each column's messages carry for the page's own (render.go, ownNext).
const YOU = 'Sam Reyes';
const versions = {};
const gets = {};
const posts = [];
let answer = { status: 202, body: '', delay: 0 };

function msgHTML([ts, uid, who, t, ap, body, rep], cont, prefix) {
  const pending = ts.startsWith('local:');
  const cls = ['msg', cont && 'cont', uid === state.self && 'own', pending && 'pending'].filter(Boolean).join(' ');
  const when = pending ? '<span class="time sending">Sending</span>' : `<time class="time" title="Today at ${t} ${ap}">${t}${cont ? '' : `<span class="ampm">${ap}</span>`}</time>`;
  let replies = '';
  if (rep) replies = `<button type="button" class="replies">${TURN}<span>${rep.n} replies</span>${rep.fresh ? '<span class="fresh">new replies</span>' : ''}${rep.last ? `<span class="last">last reply ${rep.last}</span>` : ''}</button>`;
  return `<article class="${cls}" id="${prefix}${esc(ts)}">${when}<div class="main">${cont ? '' : `<div class="who"><span class="name">${esc(who)}</span></div>`}<div class="body">${body}${replies}</div></div></article>`;
}
const parts = {
  head() {
    if (!state.open) return '<div class="head-in" data-title="slk"><span class="chan">slk</span></div>';
    const n = state.threadMsgs.length - 1;
    return `<div class="head-in" data-title="Thread in #${esc(state.chan)}" data-back="${esc(state.back)}"><span class="where">#${esc(state.chan)}</span><span class="chan">Thread from ${esc(state.threadMsgs[0][2])}</span><span class="count">${n} replies</span></div>`;
  },
  thread() {
    if (!state.open) return '<div class="msgs" data-team="" data-thread=""><p class="empty">No thread is open in slk. Open one and it shows here.</p></div>';
    return `<div class="msgs" data-team="${state.team}" data-thread="${esc(state.channel + '/' + state.ts)}" data-you="${YOU}"><div class="day" id="d-10.0">Thursday, December 3rd</div>` + state.threadMsgs.map((m, i) => msgHTML(m, i > 1 && state.threadMsgs[i - 1][1] === m[1], 'm-')).join('') + '</div>';
  },
  box() {
    if (!state.open) return '<div data-thread=""></div>';
    return `<div data-team="${state.team}" data-thread="${esc(state.channel + '/' + state.ts)}" data-draft="${esc(state.draft)}" data-blocked="${esc(state.blocked)}" data-also="Also send to #${esc(state.chan)}"></div>`;
  },
  'channel-head'() {
    if (state.notice) return '<div class="head-in" data-title="slk"><span class="chan">slk</span></div>';
    return `<div class="head-in" data-title="#${esc(state.chan)}"><span class="chan"><span class="hash">#</span>${esc(state.chan)}</span><span class="topic" title="${esc(state.topic)}">${esc(state.topic)}</span></div>`;
  },
  channel() {
    if (state.notice) return `<div class="msgs" data-team="" data-thread=""><p class="empty">${esc(state.notice)}</p></div>`;
    let out = `<div class="msgs" data-team="${state.team}" data-thread="${state.channel}/"${state.more ? ' data-more="1"' : ''}${state.wide ? ' data-wide="1"' : ''} data-you="${YOU}"${state.runUntil ? ` data-run-until="${state.runUntil}"` : ''}>`;
    state.chanMsgs.forEach((m, i) => {
      if (i === 0) out += `<div class="day" id="cd-${m[0]}">Thursday, December 3rd</div>`;
      if (m[7]) out += `<div class="day" id="cd-${m[0]}">${m[7]}</div>`;
      const nl = m[0] === state.newTS;
      if (nl) out += '<div class="newline" id="c-new">New</div>';
      out += msgHTML(m, i > 0 && !nl && !m[7] && state.chanMsgs[i - 1][1] === m[1], 'c-');
    });
    return out + '</div>';
  },
  'channel-box'() {
    if (state.notice) return '<div data-thread=""></div>';
    return `<div data-team="${state.team}" data-thread="${state.channel}/" data-draft="${esc(state.chanDraft)}" data-blocked="${esc(state.chanBlocked)}" data-placeholder="Message #${esc(state.chan)}"></div>`;
  },
  outcomes() {
    return '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>';
  },
};
function push(...names) {
  slk.push(...names);
}
const served = ['head', 'thread', 'box', 'channel-head', 'channel', 'channel-box', 'outcomes'];
const ALL = ['head', 'thread', 'box', 'channel-head', 'channel', 'channel-box'];

const slk = await stub({
  answersMovers: true, // the check answers each open-thread in its outcomes, as slk would
  part: (n) => parts[n]?.(),
  action: (body, res, req) => {
    posts.push({ origin: req.headers.origin, type: req.headers['content-type'], body });
    const a = answer;
    setTimeout(() => { res.statusCode = a.status; res.end(a.body); }, a.delay);
  },
  versions, parts: served, gets,
});
const pageURL = slk.url;

// ---------- headless Chrome over the DevTools protocol ----------
const tab = await browser({ width: 760, height: 900 });
const { cdp, js, type, mouse, shot, size, consoleLines } = tab;
const key = tab.key;
const click = (sel) => tab.click(sel, { scroll: true });
const sel = () => js(`(() => { const s = [...document.querySelectorAll('.msg.sel')]; return { ids: s.map((e) => e.id), act: s.map((e) => e.classList.contains('act')), bar: s.map((e) => [...e.querySelectorAll(':scope > .acts button')].map((b) => b.dataset.action)) }; })()`);
// A hint as text: its key caps run together ("jk Move").
const keyline = () => js(`[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))`);
const boxState = () => js('({ value: box.value, focused: document.activeElement === box, start: box.selectionStart, end: box.selectionEnd, note: document.getElementById("box-note").textContent, readOnly: box.readOnly, hidden: compose.hidden, shell: document.getElementById("box-shell").className })');
async function settle() { await sleep(250); }
// size sets the viewport, then has the browser draw a frame, which is
// when it tells the page of the new size.


const box2 = `document.querySelector('#col-chan textarea')`;
const chanBoxState = () => js(`(() => { const a = ${box2}; const d = a.closest('.dock'); return { value: a.value, focused: document.activeElement === a, placeholder: a.placeholder, note: d.querySelector('.note').textContent, hidden: d.hidden, shell: d.querySelector('.box').className, also: getComputedStyle(d.querySelector('.also')).display }; })()`);
const layout = () => js(`(() => { const d = (id) => getComputedStyle(document.getElementById(id)).display; const w = (id) => document.getElementById(id).offsetWidth; return { chan: d('col-chan'), main: d('col-main'), chanW: w('col-chan'), mainW: w('col-main'), frame: document.getElementById('frame').className, title: document.title, head: document.getElementById('head').textContent, chanHead: document.getElementById('chan-head').textContent, x: !!document.querySelector('#head .x') && getComputedStyle(document.querySelector('#head .x')).display, where: document.querySelector('#head .where') && getComputedStyle(document.querySelector('#head .where')).display, back: document.querySelector('#head .where') && getComputedStyle(document.querySelector('#head .where'), '::before').content, pinned: w('pinned'), pinnedTitle: document.querySelector('#pinned .pn')?.dataset.titleSlack }; })()`);
// The pinned sidebar (the t3 look, lib.mjs's stub serves a day of pinned
// threads) takes its width from the window, the columns get the rest,
// and the page is titled by the sidebar's rule (slk's pinned.TabTitle).
// The key line is as much narrower: it shows the first hints that fit,
// at least those a check names, and h l Columns, the sidebar being a
// column to go to.
const lineStarts = async (want, atLeast) => {
  const got = await keyline();
  return got.length >= atLeast && JSON.stringify(got) === JSON.stringify(want.slice(0, got.length));
};
// A box that shows his send at once asks slk how its words will read
// (draft-preview, box.js) when slk has not drawn them yet. The ask that
// follows a send, to the send's own place and with its words, is no act
// of his: lastPost is the last post but that ask. An ask to another
// place or with other words is the last post, and fails the row that
// reads it.
const asksFor = (ask, sent) => ask?.type === 'draft-preview' && ['send', 'reply'].includes(sent?.type) && ['team', 'channel', 'thread', 'text'].every((k) => ask[k] === sent[k]);
const lastPost = () => (asksFor(posts.at(-1)?.body, posts.at(-2)?.body) ? posts.at(-2).body : posts.at(-1)?.body);

await size(760, 900);
await tab.open(pageURL);
await tab.seen();

// ---------- 760, no thread: the channel alone ----------
let L = await layout();
const side = L.pinned > 0;
const pinnedTitles = (await lookOf(tab)).look === 't3';
check('760 with no thread: the channel column alone, 760px (less the pinned sidebar)', L.chan === 'block' && L.main === 'none' && L.chanW === 760 - L.pinned, L);
check('the header names the channel with its topic; the title is the channel (or the pinned sidebar\'s)', L.chanHead === '#kiosk-appReleases, bugs and field reports for the rental kiosk app' && L.title === (pinnedTitles ? L.pinnedTitle : '#kiosk-app'), L);
let cb = await chanBoxState();
check('the channel box: "Message #kiosk-app", no "Also send to"', !cb.hidden && cb.placeholder === 'Message #kiosk-app' && cb.also === 'none', cb);
check('opens at the newest message', await js(`(() => { const s = document.getElementById('chan-stream'); return s.scrollTop + s.clientHeight >= s.scrollHeight - 4; })()`), null);
// P1.5: beside the pinned sidebar n New thread follows i Write. "Ctrl+K
// Actions" and "? All keys" end the line at every width, and at 760
// beside the sidebar the hints after the fourth give way to them.
check('at rest the key line offers j k Move then i Write, then / Search here and : Commands last while it has room', side ? await lineStarts(['jk Move', 'i Write', 'n New thread', 'hl Columns', '/ Search here', ': Commands'], 4) : JSON.stringify(await keyline()) === JSON.stringify(['jk Move', 'i Write', '/ Search here', ': Commands']), await keyline());
const newLine = await js(`(() => { const n = document.getElementById('c-new'); return n && n.nextElementSibling.id; })()`);
check('the New line stands before the first unread message', newLine === 'c-20.0', newLine);
const shows = (sel) => js(`(() => { const a = document.querySelector(${JSON.stringify(sel)}); return a.offsetHeight >= 20 && !!a.placeholder; })()`);
check('the channel box shows its placeholder, a line high, though its column showed after it', await shows('#col-chan textarea'), null);
await shot('760-channel.png');

// ---------- the selection in the channel ----------
await key('k');
let s = await sel();
check('k selects the newest channel message, with the bar', s.ids[0] === 'c-22.0' && s.act[0], s);
// How many hints fit at 760 in each look's type before the line's end
// ("Ctrl+K Actions", "? All keys"): the t3 look's line has room for two
// more.
const openLine = ['jk Move', 'r React', '↵ Open thread', 'i Write', 'M More', 'U Mark unread', 'Y Copy link', 'K Profile'];
// P1.5: beside the pinned sidebar, in the Slack view, a message's bar and
// line have Pin (f) after Open thread.
check('its buttons hold Open thread; the key line names it', JSON.stringify(s.bar[0]) === (side ? '["react","open-thread","pin-here","copy","more"]' : '["react","open-thread","copy","more"]') && (side ? await lineStarts(['jk Move', 'r React', '↵ Open thread', 'f Pin', 'i Write', 'M More'], 4) : JSON.stringify(await keyline()) === JSON.stringify(openLine.slice(0, { slk: 6, t3: 8 }[(await lookOf(tab)).look]))), { s, k: await keyline() });
await key('k');
await key('k');
check('k moves up in the channel', (await sel()).ids[0] === 'c-20.0', await sel());
await mouse(5, 5, false);
await settle();
await shot('760-channel-selected.png');
await key('Enter');
await settle();
let p = lastPost();
check('Enter posts open-thread naming the channel message, with no thread', p?.type === 'open-thread' && p.team === 'T1' && p.channel === 'C1' && p.thread === '' && p.message === '20.0', p);
state.outcomes.push([p.id, 'refused', 'slk is editing a message. Finish or cancel the edit there first.']);
push('outcomes');
await settle();
check('a refusal shows under the channel message', (await js(`document.querySelector('#c-20\\\\.0 .main > .note')?.textContent || ''`)).startsWith('slk is editing'), null);
// The request would have moved the keys; slk refusing it in its own
// commit, slk's place as it was, moved nothing: nothing holds (page.js,
// chosen).
check('... and, slk\'s place as it was, holds nothing', !(await js('slk.holding()')), await keyline());
await click('#c-10\\.0 .replies');
await settle();
p = lastPost();
check('a click on the replies line posts open-thread for its message', p?.type === 'open-thread' && p.message === '10.0' && p.thread === '', p);
check('... and selects nothing by itself', (await sel()).ids[0] === 'c-20.0', await sel());
// slk opens it; here it shows nothing new, as when the thread is shown
// already: the request is done, and the keys act again.
state.outcomes.push([p.id, 'done']);
push('outcomes');
await settle();

// ---------- writing in the channel ----------
await key('i');
cb = await chanBoxState();
check('i puts the cursor in the channel box', cb.focused, cb);
// The line's end leaves room for four of them at 760 beside the sidebar.
const writing = ['↵ Send', 'Shift+↵ New line', 'Esc Stop writing', '@ Mention', ': Emoji'];
const wrote = await keyline();
check('writing: Send, New line, Stop writing, then Mention and Emoji while the line has room', wrote.length >= 3 && JSON.stringify(wrote) === JSON.stringify(writing.slice(0, wrote.length)), wrote);
// On a button of the box Enter presses that button (box.js): it is not
// the selected message's Enter, which opens its thread.
const openThreads = () => posts.filter((x) => x.body.type === 'open-thread').length;
const opened = openThreads();
await js(`(() => { window.picks = 0; document.querySelector('#col-chan input[type=file]').click = () => { picks++; }; })()`);
const enters = {};
for (const [name, q, did] of [
  ['Emoji', '.tool[data-list="emoji"]', `${box2}.value === ':'`],
  ['Mention someone', '.tool[data-list="mention"]', `${box2}.value === '@'`],
  ['Attach a file', '.tool[data-attach]', 'picks === 1'],
  ['Preview the draft', '.dp-tool', `document.querySelector('#col-chan .dp-tool').classList.contains('on')`],
  ['Send', '.send', `${box2}.value === ''`],
]) {
  await tab.asReader(`${box2}.focus()`); // the box open, its buttons shown
  await tab.asReader(`document.querySelector('#col-chan ${q}').focus()`);
  await key('Enter');
  await settle();
  enters[name] = { did: await js(did), opened: openThreads() - opened, sel: (await sel()).ids[0] };
  if (name === 'Preview the draft') await key('Enter');
  if (q.includes('data-list')) await key('Escape'); // the list it opened
  await js(`(() => { const a = ${box2}; a.value = ''; a.dispatchEvent(new Event('input', { bubbles: true })); })()`);
}
check('Enter on each button of the channel box presses that button, and opens no thread of the selected message', Object.values(enters).every((x) => x.did && !x.opened && x.sel === 'c-20.0'), enters);
// j, k and r on a button are not the selected message's either.
await tab.asReader(`${box2}.focus()`);
await tab.asReader(`document.querySelector('#col-chan .tool[data-list="emoji"]').focus()`);
const sentBefore = posts.length;
for (const k of ['j', 'k', 'r']) await key(k);
await settle();
check('... and j, k and r on a button move no selection, open nothing and post nothing', (await sel()).ids[0] === 'c-20.0' && posts.length === sentBefore && !(await js('slk.layers.filter((l) => l.open()).length')) && (await js(`document.activeElement === document.querySelector('#col-chan .tool[data-list="emoji"]')`)), { sel: await sel(), posts: posts.slice(sentBefore).map((x) => x.body.type) });
await tab.asReader(`${box2}.focus()`);
await type('I can look at the screen dimming after lunch.');
await settle();
await shot('760-channel-typing.png');
await key('Enter');
await settle();
p = lastPost();
check('Enter sends the message to the channel, with no thread and no broadcast', p?.type === 'send' && p.channel === 'C1' && p.thread === '' && p.text === 'I can look at the screen dimming after lunch.' && !('broadcast' in p), p);
// The page's own message for it, until slk names the send: his name and
// Sending where the time goes, as in a thread, so under someone else's
// message it does not read as theirs.
const sending = () => js(`(() => {
  const m = document.querySelector('#channel .unsent-msgs > .msg');
  const over = [...document.querySelectorAll('#channel .msgs > .msg')].at(-1);
  return m && { name: m.querySelector('.who .name')?.textContent ?? null, mark: m.querySelector(':scope > .time')?.textContent.trim(), cont: m.classList.contains('cont'), words: m.querySelector('.body').innerText.trim(), over: over.querySelector('.who .name')?.textContent ?? over.id };
})()`);
let mine = await sending();
check('at once the channel shows it as his message being sent: his name, Sending where the time goes, under the message of someone else',
  mine?.name === YOU && mine.mark === 'Sending' && !mine.cont && mine.words === 'I can look at the screen dimming after lunch.' && mine.over !== YOU, mine);
state.chanMsgs.push(['local:1', 'U9', 'Sam Reyes', '', '', '<p>I can look at the screen dimming after lunch.</p>']);
state.outcomes.push([p.id, 'pending']);
push('channel', 'outcomes');
await settle();
check('pending: the channel box empties and the message shows as sending', (await chanBoxState()).value === '' && await js(`!!document.querySelector('#c-local\\\\:1.pending')`), await chanBoxState());
state.chanMsgs.pop();
state.outcomes.at(-1)[1] = 'failed';
state.outcomes.at(-1)[2] = 'Slack did not take the message (channel_not_found).';
push('channel', 'outcomes');
await settle();
cb = await chanBoxState();
const q = JSON.stringify;
const notSent = await js(`({ msgs: document.querySelectorAll('#channel .unsent-msgs > .msg').length, said: (() => { const s = document.querySelector('#col-chan .box-said'); return s && !s.hidden ? s.querySelector('.note').textContent : null; })() })`);
check('failed: the text comes back into the empty channel box, which is the one place it stands, and the reason is the line over the box',
  cb.value === 'I can look at the screen dimming after lunch.' && q(notSent) === q({ msgs: 0, said: 'Not sent. Slack did not take the message (channel_not_found).' }), { cb, notSent });
await js(`(() => { const a = ${box2}; a.value = ''; a.dispatchEvent(new Event('input', { bubbles: true })); })()`);
// Under his own message of a moment ago it continues his run, with no
// name; someone else's message that comes in over it gives it his name.
const before = state.chanMsgs.length;
state.chanMsgs.push(['23.0', 'U9', YOU, '9:30', 'AM', '<p>I am at Pier 9 now.</p>']);
state.runUntil = Math.floor(Date.now() / 1000) + 240;
push('channel');
await settle();
await tab.endHold();
await tab.asReader(`${box2}.focus()`);
await type('The screen stays lit with the new build.');
await key('Enter');
await settle();
const again = lastPost();
mine = await sending();
check('... under his own message of a moment ago it stands under no name, continuing his run', again?.type === 'send' && mine?.cont && mine.name === null && mine.mark === 'Sending' && mine.over === YOU, { again, mine });
state.chanMsgs.push(['24.0', 'U6', 'Dario Whitlock', '9:31', 'AM', '<p>Good to hear.</p>']);
state.runUntil = 0;
push('channel');
await settle();
mine = await sending();
check('... and under a message of someone else that came in since, it has his name', mine && !mine.cont && mine.name === YOU && mine.over === 'Dario Whitlock', mine);
state.chanMsgs.length = before;
state.outcomes.push([again.id, 'failed', 'Slack did not take the message (channel_not_found).']);
push('channel', 'outcomes');
await settle();
await tab.endHold();
await key('Escape');
await js(`(() => { const a = ${box2}; a.value = ''; a.dispatchEvent(new Event('input')); })()`);
check('the thread\'s reply box stays hidden with no thread', await js('compose.hidden'), null);

// ---------- a thread opens: at 760 it takes the channel's place ----------
await js(`document.activeElement.blur()`);
await settle(); // the box rests, and the messages above it move down
const chanTop = await js(`document.getElementById('chan-stream').scrollTop`);
state.open = true;
push('head', 'thread', 'box');
await settle();
L = await layout();
check('760 with a thread: the thread takes the channel\'s place', L.chan === 'none' && L.main === 'block' && L.mainW === 760 - L.pinned, L);
check('its header goes back with "‹ #kiosk-app" and has no ✕', L.where !== 'none' && L.back.includes('‹') && L.x === 'none' && L.title === (pinnedTitles ? L.pinnedTitle : 'Thread in #kiosk-app'), L);
// slk opened the thread on its own over the channel, where the reader
// left the keyboard: the page says nothing of it, and his next key is
// the thread's (page.js).
const quiet760 = { line: await keyline(), words: await js("/Keys held|on its own/.test(document.body.innerText)") };
check('a thread slk opens over the channel at 760 holds no key, and the page says nothing of slk moving', !quiet760.words && !quiet760.line.includes('Esc Go on'), quiet760);
// At 760 the line's end leaves q Close thread no room: the list of
// actions has it then.
check('q Close thread is offered: on the key line where it has room, else in the list of actions', (await keyline()).includes('q Close thread') || await js("slk.runnable().some((p) => p.rows.some((r) => r.label === 'Close thread'))"), await keyline());
await key('k');
s = await sel();
check('the keyboard went to the thread: k selects its newest message', s.ids.includes('m-10.4') && s.act[s.ids.indexOf('m-10.4')], s);
await key('i');
check('i in the thread puts the cursor in the reply box', await js('document.activeElement === box'), null);
await key('Escape');
await mouse(5, 5, false);
check('the reply box is a line high, though its column showed after it', await shows('#box'), null);
await shot('760-thread-in-place.png');
await key('q');
await settle();
p = lastPost();
check('q posts close-thread naming the open thread', p?.type === 'close-thread' && p.channel === 'C1' && p.thread === '10.0' && p.team === 'T1', p);
state.outcomes.push([p.id, 'refused', 'slk is writing in the thread. Stop writing there first.']);
push('outcomes');
await settle();
const said = await js(`({ head: document.querySelector('#col-main .head-note')?.textContent || '', kind: document.querySelector('#col-main .head-note')?.dataset.kind || '', keyline: document.getElementById('keyline').textContent })`);
// The close would have moved the keys; refused in place, it moved
// nothing: nothing holds (page.js, chosen).
check('a refused close says why under the thread\'s header, where q and the header act, and, slk\'s place as it was, holds nothing', said.head === 'slk is writing in the thread. Stop writing there first.' && said.kind === 'refused' && !(await js('slk.holding()')), said);
// The link's tooltip says where q goes back to, in slk's words.
const backTip = () => js(`document.querySelector('#head .where').title`);
check('the back link\'s tooltip reads "Back to the channel   q"', (await backTip()) === 'Back to the channel   q', await backTip());
state.back = 'the direct message';
push('head');
await settle();
check('... and in a direct message\'s thread "Back to the direct message   q", as slk says', (await backTip()) === 'Back to the direct message   q', await backTip());
state.back = 'the channel';
push('head');
await settle();
await click('#head .where');
await settle();
check('a click on "‹ #kiosk-app" posts close-thread', lastPost()?.type === 'close-thread' && lastPost().id !== p.id, lastPost());
// slk closes it, and says the request is done in the same update.
state.open = false;
state.outcomes.push([lastPost().id, 'done']);
push('head', 'thread', 'box', 'outcomes');
await settle();
L = await layout();
check('the thread closed in slk: the channel comes back, where it was', L.chan === 'block' && L.main === 'none' && (await js(`document.getElementById('chan-stream').scrollTop`)) === chanTop, { L, chanTop, now: await js(`document.getElementById('chan-stream').scrollTop`) });
check('... and the keyboard is back in the channel, its selection kept', (await sel()).act[(await sel()).ids.indexOf('c-20.0')] === true, await sel());

// ---------- 1440: the thread beside the channel ----------
await size(1440, 900);
state.open = true;
push('head', 'thread', 'box');
await settle();
L = await layout();
// The slk look halves the frame; the t3 look's thread is a 520px panel
// at the right, as T3 Code's right panel.
if ((await lookOf(tab)).look === 'slk') check('1440 with a thread: two columns of equal width', L.chan === 'block' && L.main === 'block' && Math.abs(L.chanW - L.mainW) <= 1 && Math.abs(L.chanW + L.mainW - 1440) <= 1, L);
else check('1440 with a thread: the thread a 520px panel at the right, the channel the rest (less the pinned sidebar)', L.chan === 'block' && L.main === 'block' && L.mainW === 520 && Math.abs(L.chanW + L.mainW - (1440 - L.pinned)) <= 1, L);
check('a line parts the two columns', await js(`getComputedStyle(document.getElementById('col-main')).borderLeftWidth`) === '1px', null);
check('the thread header has a ✕ and no channel name', L.x !== 'none' && L.where === 'none', L);
// slk opened the thread on its own (no ask from the page): the keyboard
// stays in the channel, which still shows; l takes it to the thread.
s = await sel();
check('a thread slk opens on its own leaves the keyboard in the channel', s.act[s.ids.indexOf('c-20.0')] === true, s);
// It changed the thread the keys were beside: the reader goes on with Esc.
await tab.endHold();
// The thread is one he has not approved: his keys' arrival there holds
// too, and he goes on again.
await key('l');
await tab.endHold();
await key('k');
s = await sel();
check('the keyboard is in the thread; the channel keeps its selection without the bar', s.ids.includes('c-20.0') && !s.act[s.ids.indexOf('c-20.0')] && s.act[s.ids.indexOf('m-10.4')], s);
await key('h');
s = await sel();
check('h moves the keyboard to the channel', s.act[s.ids.indexOf('c-20.0')] && !s.act[s.ids.indexOf('m-10.4')], s);
await key('i');
check('i in the channel writes in the channel box', (await chanBoxState()).focused, null);
await key('Escape');
await key('l');
await key('i');
check('l and then i write in the thread\'s reply box', await js('document.activeElement === box'), null);
await key('Escape');
// Two boxes, one with a draft: only the box with the keyboard looks like
// writing; the other rests with its draft's first line and DRAFT.
state.draft = 'the receipts fix\nsecond line';
push('box');
await settle();
await key('h');
await key('i');
await settle();
const two = await js(`(() => { const t = document.getElementById('box-shell'); const c = document.querySelector('#col-chan .box'); const tag = t.querySelector('.drafttag'); return { thread: t.className, chan: c.className, tag: tag && getComputedStyle(tag).display !== 'none' && tag.textContent, rows: Math.round(box.offsetHeight / parseFloat(getComputedStyle(box).lineHeight)), color: getComputedStyle(box).color, quote: getComputedStyle(document.body).getPropertyValue('--ink-quote').trim() }; })()`);
check('resting with a draft: DRAFT, one line in the quote colour, and only the box with the keyboard looks like writing', /\bdraft\b/.test(two.thread) && !/\bon\b/.test(two.thread) && two.tag === 'DRAFT' && two.rows === 1 && /\bon\b/.test(two.chan) && !/\bdraft\b/.test(two.chan), two);
await shot('1440-box-resting-draft.png');
await key('Escape');
await settle();
check('each box carries one DRAFT tag', await js(`[...document.querySelectorAll('.box')].map((b) => b.querySelectorAll('.drafttag').length).join()`) === '1,1', await js(`[...document.querySelectorAll('.box')].map((b) => b.querySelectorAll('.drafttag').length).join()`));
check('... and a box without a draft and without the keyboard rests plain', !/\b(on|draft)\b/.test(await js(`document.querySelector('#col-chan .box').className`)), await js(`document.querySelector('#col-chan .box').className`));
await key('l');
state.draft = '';
push('box');
await settle();
await mouse(5, 5, false);
await settle();
await shot('1440-channel-thread.png');
await click('#head .x');
await settle();
check('the ✕ posts close-thread', lastPost()?.type === 'close-thread' && lastPost().thread === '10.0', lastPost());
state.open = false;
push('head', 'thread', 'box');
await settle();
L = await layout();
check('1440 with no thread: the channel alone, the full width (less the pinned sidebar)', L.chan === 'block' && L.main === 'none' && L.chanW === 1440 - L.pinned, L);
await shot('1440-channel.png');

// ---------- older messages ----------
// drawn has the browser draw a frame, when it sends the scroll events.
async function drawn() {
  await cdp('Page.captureScreenshot', { format: 'png' });
  await settle();
}
// Short enough that the channel's messages overflow it in either look's type.
await size(760, 500);
const asked = () => posts.filter((x) => x.body.type === 'older').slice(base).map((x) => x.body);
const base = posts.filter((x) => x.body.type === 'older').length;
await js(`document.getElementById('chan-stream').scrollTop = 1`);
await drawn();
await js(`document.getElementById('chan-stream').scrollTop = 0`);
await drawn();
let o = asked();
check('scrolling up to the top asks slk for older messages, once', o.length === 1 && o[0].channel === 'C1' && o[0].thread === '' && o[0].team === 'T1', o);
const anchorTop = await js(`document.getElementById('c-10.0').getBoundingClientRect().top`);
state.chanMsgs.unshift(['5.0', 'U2', 'Rowan Ashby', '4:10', 'PM', '<p>An older message about the card readers.</p>'], ['6.0', 'U4', 'Tomás Varga', '4:20', 'PM', '<p>Another older one.</p>']);
push('channel');
await settle();
await drawn();
const anchorNow = await js(`document.getElementById('c-10.0').getBoundingClientRect().top`);
check('older messages come in above without moving what the reader reads', Math.abs(anchorNow - anchorTop) <= 1, { anchorTop, anchorNow });
check('... and keeping the place, a scroll down, asks nothing', asked().length === 1, asked());
await js(`document.getElementById('chan-stream').scrollTop = 0`);
await drawn();
check('scrolling up to the new top asks again', asked().length === 2, asked());
await js(`(() => { const s = document.getElementById('chan-stream'); s.scrollTop = s.scrollHeight; })()`);
await drawn();
state.chanMsgs.push(['23.0', 'U4', 'Tomás Varga', '9:30', 'AM', '<p>On my way to Pier 9.</p>']);
push('channel');
await settle();
await drawn();
check('a new message at the bottom asks nothing', asked().length === 2, asked());
const newestAsked = () => posts.filter((x) => x.body.type === 'newest').map((x) => x.body);
check('at the bottom of a window that never widened, the page asks for no newest', newestAsked().length === 0, newestAsked());
// slk widened the window (older came in): back at the bottom, the page
// asks slk for the newest only, once.
state.wide = true;
push('channel');
await settle();
await js(`document.getElementById('chan-stream').scrollTop = 0`);
await drawn();
await js(`(() => { const s = document.getElementById('chan-stream'); s.scrollTop = s.scrollHeight; })()`);
await drawn();
await js(`document.getElementById('chan-stream').scrollTop -= 1`);
await drawn();
await js(`(() => { const s = document.getElementById('chan-stream'); s.scrollTop = s.scrollHeight; })()`);
await drawn();
let n = newestAsked();
check('back at the newest message in a widened window, the page asks slk for the newest only, once', n.length === 1 && n[0].channel === 'C1' && n[0].thread === '' && n[0].team === 'T1', n);
state.wide = false;
push('channel');
await settle();
// A short column at its newest message: something under the last message
// going away, as a question there does when it closes, pulls the scroll up
// with it. That is the browser keeping the scroll in range, not the
// reader, so it asks for nothing.
// The tail is tall enough that its bottom is past 400, where the page
// would ask again.
await js(`[...document.querySelectorAll('#channel article.msg')].slice(0, -3).forEach((m) => { m.style.display = 'none'; })`);
await drawn();
await js(`(() => { const s = document.getElementById('chan-stream'); const t = document.createElement('div'); t.id = 'tail'; t.style.height = '800px'; s.append(t); s.scrollTop = s.scrollHeight; })()`);
await drawn();
const shrink = { before: asked().length, from: await js(`document.getElementById('chan-stream').scrollTop`) };
await js(`document.getElementById('tail').remove()`);
await drawn();
shrink.to = await js(`document.getElementById('chan-stream').scrollTop`);
check('the column shrinking under the reader at its newest message asks for no older ones', shrink.from > 400 && shrink.to < 200 && asked().length === shrink.before, { ...shrink, asked: asked() });
// The same reader's view getting taller and a little shorter again in one
// task, as it does when his keys are held from the box: the box closes
// and the banner comes in. The browser pulls the scroll up into range,
// and the next frame sends that scroll's event before the page has put
// the stream back at its newest message (a frame sends its scroll events
// before it runs the observers). The stream is short of its newest then,
// by no scroll of his: it asks for nothing. gap stands in for the box and
// the banner; the view is first made short enough that the stream
// scrolls by 150 px or more (in the slk look it scrolls by more with no
// gap at all), and the view growing pulls it up to under the 200 where
// a scroll up asks.
const flux = await js(`(() => {
  const s = document.getElementById('chan-stream');
  const gap = document.createElement('div');
  gap.id = 'gap';
  gap.style.flex = 'none';
  s.after(gap);
  let h = 0;
  // At least 60: the view grows by that much below. The message that was
  // not sent still stands at the channel's foot.
  while ((s.scrollHeight - s.clientHeight < 150 || h < 60) && h < 1000) gap.style.height = (h += 10) + 'px';
  s.scrollTop = s.scrollHeight;
  return { h, top: s.scrollTop };
})()`);
await drawn();
flux.before = asked().length;
Object.assign(flux, await js(`(async () => {
  const s = document.getElementById('chan-stream');
  const gap = document.getElementById('gap');
  gap.style.height = '${flux.h - 60}px';
  const clamped = s.scrollTop;
  gap.style.height = '${flux.h - 40}px';
  const short = s.scrollHeight - s.clientHeight - s.scrollTop;
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  return { clamped, short };
})()`));
await drawn();
flux.end = await js(`(() => { const s = document.getElementById('chan-stream'); return s.scrollHeight - s.clientHeight - s.scrollTop; })()`);
check('the view growing and getting a little shorter again in one task under the reader at its newest message asks for no older ones, and the stream is back at its newest',
  flux.top >= 100 && flux.clamped < 200 && flux.clamped < flux.top && flux.short >= 10 && asked().length === flux.before && flux.end <= 4, { ...flux, asked: asked() });
await js(`document.getElementById('gap').remove()`);
await drawn();
push('channel');
await settle();

// ---------- another conversation while the thread hid the channel ----------
await js(`document.getElementById('chan-stream').scrollTop = 300`);
await settle();
state.open = true;
push('head', 'thread', 'box');
await settle();
state.open = false;
state.channel = 'C2';
state.chan = 'field-ops';
push('head', 'thread', 'box', 'channel-head', 'channel', 'channel-box');
await settle();
check('slk closed the thread and showed another channel: it opens at its newest message', await js(`(() => { const s = document.getElementById('chan-stream'); return s.scrollTop + s.clientHeight >= s.scrollHeight - 4; })()`), await js(`document.getElementById('chan-stream').scrollTop`));
check('... with its own placeholder', (await chanBoxState()).placeholder === 'Message #field-ops', await chanBoxState());

// ---------- a view the page cannot draw ----------
state.notice = "slk is showing Threads, which this page can't show yet.";
push('channel-head', 'channel', 'channel-box');
await settle();
check('slk showing Threads: one plain line names it, and the box hides', (await js(`document.querySelector('#channel .empty')?.textContent`)) === state.notice && (await chanBoxState()).hidden, null);
await shot('760-notice.png');

// ---------- g g and G with no message selected ----------
// A conversation or thread the page shows with no act of his has no
// message selected. g g there goes to the first message, as the
// terminal's g g does (the oldest it holds), and the scroll up asks slk
// for older ones; G goes to the newest. Short enough that the channel's
// messages overflow, wide enough for the thread beside them.
Object.assign(state, { notice: '', open: true, more: true });
await size(1440, 500);
const ends = () => js(`Object.fromEntries(['channel', 'thread'].map((c) => { const all = [...document.querySelectorAll('#' + c + ' article.msg')]; return [c, [all[0]?.id, all.at(-1)?.id]]; }))`);
const selectedIn = (c) => js(`document.querySelector('#${c} .msg.sel')?.id || ''`);
const noneSelected = {};
for (const keys of ['g g', 'G']) {
  await tab.open(pageURL);
  const got = { atFirst: (await sel()).ids };
  const olderBefore = posts.filter((x) => x.body.type === 'older').length;
  for (const c of ['channel', 'thread']) {
    await tab.asReader(`slk.focusColumn(document.getElementById('${c}'))`);
    const at = await js('slk.col.id');
    for (const k of keys.split(' ')) await key(k);
    await drawn();
    got[c] = at === c ? await selectedIn(c) : `the keys were in ${at}`;
  }
  got.olderAsked = posts.filter((x) => x.body.type === 'older').length - olderBefore;
  noneSelected[keys] = got;
}
const e = await ends();
check('with no message selected, g g selects the first message of the channel and of the thread, and asks slk for the channel\'s older messages once; G selects the newest of each and asks for none',
  JSON.stringify(noneSelected) === JSON.stringify({ 'g g': { atFirst: [], channel: e.channel[0], thread: e.thread[0], olderAsked: 1 }, G: { atFirst: [], channel: e.channel[1], thread: e.thread[1], olderAsked: 0 } }), { noneSelected, ends: e });

const errors = consoleLines.filter((l) => !/404 \(Not Found\)/.test(l));
check('no script errors', errors.length === 0, consoleLines);
done();
