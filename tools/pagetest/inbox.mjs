// The Inbox (inbox.js) and the agent's state on a thread (agents.js):
// the Inbox's row at the top of the list, the Inbox over the
// conversation's column with its four groups, its keys and clicks and
// the actions they send, the empty Inbox, the pill on a replies line and
// the strip over an open thread. The Inbox, agents and list parts are as
// internal/gui renders them from invented content (fixture/inbox,
// written by `tools/go.sh test ./internal/gui -run TestInboxFixtures
// -args -write-fixtures`); the channel and thread parts are built here.
//
//   node tools/pagetest/inbox.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { lookOf, stub, browser, check, done, sleep, esc, fixture } from './lib.mjs';

const fx = (name) => fs.readFileSync(fixture('inbox', name), 'utf8');

// ---------- the stub slk ----------
const TURN = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3v4.5a2 2 0 0 0 2 2h7M9.5 6.5l3 3-3 3"/></svg>';
// The sidebar's notice of a row marked done and its Slack row, which
// counts one fewer, as slk renders them (pinned-done.html), in the
// stub's day of pinned threads.
const pinnedDay = fs.readFileSync(fixture('pinned', 'day.html'), 'utf8');
const doneNotice = fx('pinned-done.html').match(/<div class="pn-notice".*?<\/button><\/div>/)[0];
const slackRow = /<div class="pn-nav pn-stop" role="button" data-nav="slack"[^]*?<\/div>/;
const pinnedDone = pinnedDay.replace(slackRow, fx('pinned-done.html').match(slackRow)[0]).replace('<div class="pn-snooze"', doneNotice + '<div class="pn-snooze"');
// What slk commits with that notice (its pageInboxDone): the Inbox with
// the row out of Waiting and done in Earlier, and the list and the
// sidebar's Slack row with one fewer waiting. The notice names "Dario, Soren", so the stand-in marks
// that row and no other.
const DONE = 'G1/';
const state = {
  inbox: fx('inbox.html'),
  list: fx('list.html'),
  agents: fx('agents.html'),
  pinned: undefined, // the stub's day of pinned threads (lib.mjs), until a row is marked done
  thread: null, // [channel, ts] of the thread open in slk
  outcomes: [],
  refuse: '', // the reason the next action is refused with, if any
};
// The channel: [ts, who, time, body, replies]; three threads have an agent.
const chanMsgs = [
  ['10.0', 'Ines Okafor', '8:12', 'Kiosks at <strong>Dockside</strong> lose queued rentals when they are offline for more than ten minutes.', '7 replies'],
  ['12.0', 'Dockhand', '8:30', 'Build <strong>4.8.2-rc1</strong> passed: 212 tests ran and none failed.', '2 replies'],
  ['20.0', 'Mei-Lin Castell', '9:02', 'The new map tiles are in. Can someone fix how the Harbor Loop labels wrap at small sizes?', '4 replies'],
  ['21.0', 'Dario Whitlock', '9:20', 'Field report from Pier 9: the screen dims after 30 seconds, even while a rider is paying.', '3 replies'],
];
const msg = ([ts, who, t, body, rep], prefix) => `<article class="msg" id="${prefix}${esc(ts)}"><time class="time">${t}<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">${esc(who)}</span></div>`
  + `<div class="body"><p>${body}</p>${rep && prefix === 'c-' ? `<button type="button" class="replies">${TURN}<span>${rep}</span></button>` : ''}</div></div></article>`;
const parts = {
  list: () => state.list,
  inbox: () => state.inbox,
  agents: () => state.agents,
  pinned: () => state.pinned,
  'channel-head': () => '<div class="head-in" data-title="#kiosk-app"><span class="chan"><span class="hash">#</span>kiosk-app</span></div>',
  channel: () => '<div class="msgs" data-team="T1" data-thread="C1/"><div class="day" id="cd-10.0">Today</div>' + chanMsgs.map((m) => msg(m, 'c-')).join('') + '</div>',
  'channel-box': () => '<div data-team="T1" data-thread="C1/" data-draft="" data-blocked="" data-placeholder="Message #kiosk-app"></div>',
  head: () => (state.thread ? `<div class="head-in" data-title="Thread in #kiosk-app"><span class="where">#kiosk-app</span><span class="chan">Thread from ${esc(chanMsgs.find((m) => m[0] === state.thread[1])?.[1] || 'Mei-Lin Castell')}</span><span class="count">4 replies</span></div>`
    : '<div class="head-in" data-title="slk"><span class="chan">slk</span></div>'),
  thread: () => {
    if (!state.thread) return '<div class="msgs" data-team="" data-thread=""><p class="empty">No thread is open in slk. Open one and it shows here.</p></div>';
    const [ch, ts] = state.thread;
    const first = chanMsgs.find((m) => m[0] === ts) || chanMsgs[2];
    return `<div class="msgs" data-team="T1" data-thread="${esc(ch + '/' + ts)}"><div class="day" id="d-${esc(ts)}">Today</div>` + msg([ts, first[1], first[2], first[3]], 'm-')
      + msg([ts + '1', 'Rowan Ashby', '9:30', 'They wrap at the smallest size. Asking Claude to shorten them.'], 'm-')
      + msg([ts + '2', 'Claude', '9:58', 'I can cut the labels to two lines, or keep one line and shrink the type. Which do you want?'], 'm-') + '</div>';
  },
  box: () => (state.thread ? `<div data-team="T1" data-thread="${esc(state.thread.join('/'))}" data-draft="" data-blocked="" data-also="Also send to #kiosk-app"></div>` : '<div data-thread=""></div>'),
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>',
};
const all = Object.keys(parts);

const s = await stub({
  part: (name) => parts[name]?.(),
  parts: all,
  action(b, res) {
    res.statusCode = 202;
    res.end();
    if (b.type === 'inbox-fetch') return; // quiet: no outcome
    if (state.refuse) {
      state.outcomes.push([b.id, 'refused', state.refuse]);
      state.refuse = '';
      return s.push('outcomes');
    }
    state.outcomes.push([b.id, 'done', '']);
    if (b.type === 'inbox-open' && b.thread) state.thread = [b.channel, b.thread];
    if (b.type === 'close-thread') state.thread = null;
    if (b.type === 'inbox-done' && b.key === DONE) Object.assign(state, { pinned: pinnedDone, inbox: fx('inbox-done.html'), list: fx('list-done.html') });
    if (b.type === 'undo-thread-move') Object.assign(state, { pinned: undefined, inbox: fx('inbox.html'), list: fx('list.html') });
    setTimeout(() => s.push(...all), 30);
  },
});

const page = await browser({ width: 1440, height: 900 });
await page.open(s.url);
await sleep(500);
const t3 = (await lookOf(page)).look === 't3';

const q = (sel) => page.js(`!!document.querySelector(${JSON.stringify(sel)})`);
const text = (sel) => page.js(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? null`);
const texts = (sel) => page.js(`[...document.querySelectorAll(${JSON.stringify(sel)})].map((e) => e.textContent)`);
const visible = (sel) => page.js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && e.getClientRects().length > 0; })()`);
const keyline = () => page.js("document.getElementById('hints').textContent");
const picked = () => page.js("document.querySelector('.ilist .irow.at')?.dataset.key || ''");
const keys = () => page.js("[...document.querySelectorAll('.ilist .irow')].map((r) => r.dataset.key)");
const waits = () => page.js("[...document.querySelectorAll('.ilist .irow[data-waits]')].map((r) => r.dataset.key)");
const posts = (type, from = 0) => s.posts.slice(from).filter((p) => p.type === type);
const lastPost = () => s.posts.at(-1) || {};
const settle = () => sleep(250);
// colour resolves a custom property to the colour the page draws it in.
const colour = (prop) => page.js(`(() => { const e = document.createElement('i'); e.style.color = 'var(${prop})'; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); return c; })()`);
const colourOf = (sel) => page.js(`getComputedStyle(document.querySelector(${JSON.stringify(sel)})).color`);

// ---------- the list's Inbox row ----------
check('the Inbox is the list\'s first row, above Threads and Activity', JSON.stringify(await texts('#list .lview .nm')) === '["Inbox","Threads","Activity"]', await texts('#list .lview .nm'));
check('it carries what waits in the amber pill, said in words', await text('#list [data-view="inbox"] .pill') === '4'
  && await page.js("document.querySelector('#list [data-view=\"inbox\"] .pill').getAttribute('aria-label')") === '4 wait for you');
check('the Inbox is not shown until asked for', !await visible('.ibox') && await visible('#chan-stream'));

// ---------- the pill on a replies line ----------
const pill = (ts) => page.js(`(() => { const p = document.querySelector('[id=\"c-${ts}\"] .replies .agent-pill'); return p && { state: p.querySelector('.agent-state').dataset.state, word: p.querySelector('.agent-state').textContent, shape: !!p.querySelector('.agent-state svg path, .agent-state svg circle'), title: p.querySelector('.agent-title')?.textContent || '' }; })()`);
check('a thread whose agent waits has a pill on its replies line: the words and a shape', JSON.stringify(await pill('20.0')) === JSON.stringify({ state: 'waits', word: 'Waits for you', shape: true, title: 'Fix the label wrap' }), await pill('20.0'));
check('a thread whose agent works says Working', (await pill('10.0'))?.word === 'Working', await pill('10.0'));
check('a thread whose agent finished says Done, as its pinned row does', (await pill('21.0'))?.word === 'Done', await pill('21.0'));
check('a thread with no agent has no pill', !await q('[id="c-12.0"] .agent-pill'));
check('working is blue and waits is amber, never by colour alone', await colourOf('[id="c-10.0"] .agent-state') === await colour('--blue') && await colourOf('[id="c-20.0"] .agent-state') === await colour('--amber'));
check('... each shape in its word\'s colour, not the replies line\'s grey', await page.js("[...document.querySelectorAll('.agent-pill .agent-state')].every((s) => getComputedStyle(s.querySelector('svg')).color === getComputedStyle(s).color)"));
check('no strip with no thread open', !await visible('.agent-strip'));
await page.shot('inbox-channel-pill-1440.png');
await page.size(760, 900);
await page.shot('inbox-channel-pill-760.png');
await page.size(1440, 900);

// ---------- the Inbox over the column ----------
let from = s.posts.length;
await page.click('#list [data-view="inbox"]');
await settle();
const shown = { chan: await text('.vhead .chan'), box: await visible('.ibox'), stream: await visible('#chan-stream'), title: await page.js('document.title') };
check('a click on its row shows the Inbox in the column, titled for it', JSON.stringify(shown) === JSON.stringify({ chan: 'Inbox', box: true, stream: false, title: 'Inbox' }), shown);
check('its header says what each group holds', await text('.vhead .count') === '4 wait for you · 2 agents working · 2 new in Slack', await text('.vhead .count'));
check('opening it has slk read the Activity feed once, for the workspace', posts('inbox-fetch', from).length === 1 && posts('inbox-fetch', from)[0].team === 'T1', s.posts.slice(from));
check('the list marks the Inbox as what the column shows', await q('#list .lrow[data-view="inbox"][data-shown]'));
check('the four groups in order', JSON.stringify(await texts('.ilist .igroup .iname')) === '["Waiting for you","Agents working","New in Slack","Earlier today"]', await texts('.ilist .igroup .iname'));
check('Waiting says its rule', await text('.ilist [data-group="waiting"] .rule') === 'A row stays until you answer it. Reading does not clear it.');
const reasons = await page.js("[...document.querySelectorAll('.ilist [data-group=\"waiting\"] .why')].map((w) => [w.dataset.reason, w.lastChild.textContent, !!w.querySelector('.ig svg, .ig b')])");
check('each row that waits says its reason in words beside a shape', JSON.stringify(reasons) === JSON.stringify([['agent-waits', 'Waits for you', true], ['mention', 'Mentioned you', true], ['dm', 'Direct message', true], ['agent-finished', 'Done', true]]), reasons);
check('each row shows who wrote, the message and when', await text('.ilist .irow[data-channel="C2"] .by') === 'Ines Okafor' && /can you check the labels/.test(await text('.ilist .irow[data-channel="C2"] .body p')) && await text('.ilist .irow[data-channel="C2"] .when') === '8:00 AM');
check('what waits is amber, an agent at work blue', await colourOf('.ilist .why[data-reason="mention"]') === await colour('--amber') && await colourOf('.ilist .why[data-reason="working"]') === await colour('--blue'));
check('a message\'s markup is text, not HTML', !await q('.ilist script') && /<script>x<\/script>/.test(await text('.ilist .irow[data-channel="G1"] .body')));
await page.mouse(100, 860);
await page.shot('inbox-1440.png');
await page.js("document.querySelector('.vstream').scrollTop = 1e6");
await settle();
check('Earlier today is last, below the rest', await visible('.ilist [data-group="earlier"]') && JSON.stringify(await texts('.ilist [data-group="earlier"] .why')) === '["You replied","Marked done"]', await texts('.ilist [data-group="earlier"] .why'));
await page.shot('inbox-end-1440.png');
await page.size(760, 900);
await page.shot('inbox-end-760.png');
await page.size(1440, 900);
await page.js("document.querySelector('.vstream').scrollTop = 0");

// ---------- its keys ----------
await page.key('l');
const k = await keys();
const w = await waits();
// The Inbox takes the plain keys ahead of the page and leaves it a few
// (a and A among them): the list of actions shows a row of Everywhere
// its key only where pressing the key runs the row.
const everyKeys = await page.js("Object.fromEntries(slk.runnable().at(-1).rows.map((r) => [r.label, r.keys.join()]))");
check('with the keyboard in the Inbox the list of actions shows a on Go to next unread conversation, which the Inbox leaves to the page, and no : on Open slk\'s command line, which does nothing there',
  everyKeys['Go to next unread conversation'] === 'a' && everyKeys["Open slk's command line"] === '', everyKeys);
// The keyboard coming into the Inbox starts on its first row, as it
// does in the sidebar: Enter has a row to open.
const line = await keyline();
await page.shot('inbox-keyboard-enters-1440.png');
check('the keyboard moving into the Inbox selects its first row, and the key line offers Open', await picked() === k[0] && /↵\s*Open/.test(line), { picked: await picked(), line });
check('the key line names Move, Open and Mark done', ['Move', 'Open', 'Mark done'].every((x) => line.includes(x)) && !line.includes('Next that waits'), line);
await page.key('j');
await page.key('k');
await page.key('ArrowDown');
check('j, k and the arrows move', await picked() === k[1], await picked());
await page.key('G');
check('G goes to the last row', await picked() === k.at(-1));
await page.key('g');
await page.key('g');
check('g g goes to the first', await picked() === k[0]);
// a is the terminal's next unread conversation here too: slk moves, and
// the Inbox goes when slk shows another conversation.
from = s.posts.length;
await page.key('a');
await settle();
check('a asks slk for the next unread conversation, as everywhere, and moves nothing in the Inbox', posts('walk-unread', from).length === 1 && posts('walk-unread', from)[0].step === 1 && await picked() === k[0], { posts: s.posts.slice(from), picked: await picked() });
await page.key('j');
await page.key('j');
check('j j goes on to the third row, the third that waits', await picked() === w[2], { picked: await picked(), w });
await page.key('?');
await settle();
const allInbox = await page.js(`[...[...document.querySelectorAll('.allkeys section')].find((s) => s.querySelector('h3').textContent === 'Inbox')?.querySelectorAll('.row') || []].map((r) => r.querySelector('.keys').textContent.replace(/\\s+/g, '') + ' ' + r.querySelector('.what').textContent)`);
await page.key('Escape');
check('All keys lists the Inbox\'s keys', JSON.stringify(allInbox) === JSON.stringify(['jk Move', '↵ Open', 'e Mark done', 'Esc Back']), allInbox);
check('Esc on All keys leaves the Inbox up', await visible('.ibox'));

from = s.posts.length;
// Each frame from the press on says what it shows: the notice, whether
// the row still waits, and the four counts of what waits (the Inbox's
// header, its Waiting group, the list's Inbox row, the sidebar's Slack
// row: none of the four that wait is a pinned thread).
const shownNow = `({ notice: (() => { const t = document.getElementById('pn-toast'); return !!t && !t.hidden ? t.querySelector('.t b')?.textContent + ' · ' + t.querySelector('.tt')?.textContent : ''; })(),
  waits: !!document.querySelector('.igroup[data-group="waiting"] .irow[data-key="${DONE}"]'), earlier: !!document.querySelector('.igroup[data-group="earlier"] .irow[data-key="${DONE}"]'),
  counts: [document.querySelector('.vhead .count')?.textContent.match(/^\\d+/)?.[0], document.querySelector('.igroup[data-group="waiting"] .n')?.textContent, document.querySelector('#list .lrow[data-view="inbox"] .pill')?.textContent, document.querySelector('#pinned .pn-nav[data-nav="slack"] .pn-count')?.textContent].join(' ') })`;
const watchFrames = () => page.js(`(window.__frames = [], window.__watch = true, (function tick() { if (!window.__watch) return; window.__frames.push(${shownNow}); requestAnimationFrame(tick); })(), 0)`);
const framesSeen = () => page.js('(window.__watch = false, window.__frames)');
const restShown = await page.js(shownNow);
const doneRow = w[2];
// The ask the row shows, read while it waits: a row marked done shows none.
const doneAsk = await page.js(`document.querySelector('.ilist .irow[data-key="${doneRow}"]').dataset.ask`);
await watchFrames();
await page.key('e');
await settle();
const doneFrames = await framesSeen();
check('e asks slk to mark the selected row done, naming it and the ask it shows, and sends nothing else', s.posts.length === from + 1 && lastPost().type === 'inbox-done' && lastPost().key === doneRow && lastPost().team === 'T1' && lastPost().channel === doneRow.split('/')[0]
  && !!doneAsk && lastPost().ask === doneAsk, { posts: s.posts.slice(from), doneAsk });
check('... and the selection goes on to the next that waits', await picked() === w[3], await picked());

// slk says the row was marked done in the sidebar's notice, which names
// it, and u (or its Undo) takes the mark back, as e and u do on a pinned
// thread.
const toast = () => page.js("(() => { const t = document.getElementById('pn-toast'); return !t || t.hidden ? null : { what: t.querySelector('.t b')?.textContent, title: t.querySelector('.tt')?.textContent, undo: t.querySelector('.pn-undo')?.textContent || '' }; })()");
// The notice and the list agree in every frame: once "Marked done ·
// Dario, Soren" shows, that row has left Waiting for Earlier and each
// count is one less.
const withNotice = doneFrames.filter((f) => f.notice);
const agrees = (f) => f.notice === 'Marked done · Dario, Soren' && !f.waits && f.earlier && f.counts === '3 3 3 3';
check('the notice and the list agree in every frame: before it the row waits and the counts say 4; from the first frame that shows "Marked done · Dario, Soren" the row is out of Waiting, in Earlier, and the header, the group, the list and the sidebar\'s Slack row each say 3',
  doneRow === DONE && restShown.waits && restShown.counts === '4 4 4 4' && withNotice.length > 0 && withNotice.every(agrees) && doneFrames.filter((f) => !f.notice).every((f) => f.waits && f.counts === '4 4 4 4'),
  { restShown, frames: doneFrames.length, withNotice: withNotice.length, firstWithNotice: withNotice[0], disagree: doneFrames.filter((f) => (f.notice ? !agrees(f) : !f.waits || f.counts !== '4 4 4 4')).slice(0, 3) });
check('a row marked done shows the notice: "Marked done", the row\'s name, and Undo with its key', JSON.stringify(await toast()) === JSON.stringify({ what: 'Marked done', title: 'Dario, Soren', undo: 'Undou' }), await toast());
// The notice shows for five seconds, and on a busy machine the picture
// alone can take longer: the pointer rests on the notice's words, which
// holds it (pinned.js, holdToast), until u is pressed. After a picture
// Chrome acts as if the pointer stood at half its place, so it is put
// back.
const restOnNotice = async () => {
  const [x, y] = await page.js("(() => { const r = document.querySelector('#pn-toast .t b').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()");
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
};
await restOnNotice();
await page.shot('inbox-marked-done-notice-1440.png');
await restOnNotice();
// u acts once a click on the notice's Undo would (pinned.js, slk.keyStill).
const untilUndoActs = async () => page.untilClickActs(await page.js("(() => { const r = document.querySelector('#pn-toast .pn-undo').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()"));
await untilUndoActs();
const undoRow = await page.js("slk.runnable().at(-1).rows.find((r) => r.label === 'Undo the move')?.keys.join() ?? null");
check('while the notice shows, with the keyboard in the Inbox, the list of actions has u on Undo the move, which the Inbox leaves to the page then', undoRow === 'u', undoRow);
from = s.posts.length;
await page.key('u');
await settle();
const undo = posts('undo-thread-move', from)[0];
const undone = await page.js(shownNow);
await page.shot('inbox-after-undo-1440.png');
check('after Undo the row waits again where it was, the four counts say 4 and the notice is gone', undone.notice === '' && undone.waits && !undone.earlier && undone.counts === '4 4 4 4' && JSON.stringify(await waits()) === JSON.stringify(w), { undone, waits: await waits() });
check('u asks slk to take the mark back, naming the notice and its row', s.posts.length === from + 1 && undo?.move === 1 && undo?.channel === 'G1' && undo?.thread === '' && undo?.team === 'T1', s.posts.slice(from));
check('... and the notice goes once slk has', await toast() === null, await toast());

// A row that waits has a Mark done button while the mouse is on it: it
// stands in room the row keeps for it, over no text, and a click on it
// marks that row, as e does.
const rowBox = (key) => page.js(`(() => { const r = document.querySelector('.ilist .irow[data-key="${key}"]'); const b = r.querySelector(':scope > .vacts'); const box = (e) => { const x = e.getBoundingClientRect(); return [x.left, x.top, x.right, x.bottom].map(Math.round); };
  const text = (e) => { const g = document.createRange(); g.selectNodeContents(e); return [...g.getClientRects()].map((x) => [x.left, x.top, x.right, x.bottom].map(Math.round)); };
  return { row: box(r), bar: b && getComputedStyle(b).display !== 'none' ? box(b) : null, title: b?.querySelector('.vact')?.title || '', name: b?.querySelector('.vact')?.getAttribute('aria-label') || '', texts: [...r.querySelectorAll('.where, .body')].flatMap(text) }; })()`);
const meet = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
const byMouse = DONE; // the row the stand-in's notice names
const before = await rowBox(byMouse);
await page.mouse((before.row[0] + before.row[2]) / 2, (before.row[1] + before.row[3]) / 2, false);
await settle();
const hovered = await rowBox(byMouse);
// It is drawn as a pinned row's own buttons are: 24 px square, a 1 px
// edge, a fill, the radius 6, and the bold ink under the pointer.
const drawn = () => page.js(`(() => { const b = document.querySelector('.ilist .irow[data-key="${byMouse}"] > .vacts .vact'), c = getComputedStyle(b), r = b.getBoundingClientRect(), i = b.querySelector('svg').getBoundingClientRect();
  return { size: [r.width, r.height].join('x'), radius: c.borderRadius, edge: c.boxShadow, fill: c.backgroundColor, ink: c.color, icon: [i.width, i.height].join('x') }; })()`);
const likeRow = await page.js(`(() => { const e = document.createElement('i'); document.body.append(e); const v = (p) => { e.style.color = 'var(' + p + ')'; return getComputedStyle(e).color; }; const o = { fill: v('--pn-open'), line: v('--line-strong'), muted: v('--ink-muted'), bold: v('--ink-bold') }; e.remove(); return o; })()`);
const btnRest = await drawn();
const [bx, by] = await page.js(`(() => { const r = document.querySelector('.ilist .irow[data-key="${byMouse}"] > .vacts .vact').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: bx, y: by });
await sleep(80);
const btnOver = await drawn();
check('a row that waits shows a Mark done button under the mouse, named with its key ("Mark done (e)") in its tooltip and its name', !!hovered.bar && hovered.title === 'Mark done (e)' && hovered.name === 'Mark done (e)', hovered);
if (t3) {
  check('the button is drawn as the sidebar\'s row buttons are: 24 px square, radius 6, a 1 px edge in the strong line, the open row\'s fill, a 14 px icon in the muted ink; under the pointer the fill stays and the icon takes the bold ink',
    btnRest.size === '24x24' && btnRest.radius === '6px' && btnRest.edge === `${likeRow.line} 0px 0px 0px 1px` && btnRest.fill === likeRow.fill && btnRest.ink === likeRow.muted && btnRest.icon === '14x14' && btnOver.fill === likeRow.fill && btnOver.ink === likeRow.bold, { btnRest, btnOver, likeRow });
} else {
  check('the button is 24 px square with a 1 px edge and a fill, so it reads as a button', btnRest.size === '24x24' && btnRest.edge !== 'none' && btnRest.fill !== 'rgba(0, 0, 0, 0)', btnRest);
}
check('... inside the row and over none of its text', !!hovered.bar && hovered.bar[0] >= hovered.row[0] && hovered.bar[2] <= hovered.row[2] && hovered.bar[1] >= hovered.row[1] && hovered.bar[3] <= hovered.row[3] && !hovered.texts.some((t) => meet(t, hovered.bar)), hovered);
check('a row that does not wait has no such button', !await q('.ilist .irow:not([data-waits]) .vacts'));
await page.shot('inbox-mark-done-button-1440.png');
// After a picture Chrome acts as if the pointer stood at half its place,
// off this row, and the button shows only on a row under the pointer:
// the pointer comes back onto the row before the click.
await page.mouse((before.row[0] + before.row[2]) / 2, (before.row[1] + before.row[3]) / 2, false);
await settle();
const aimed = await rowBox(byMouse);
from = s.posts.length;
await page.click(`.ilist .irow[data-key="${byMouse}"] > .vacts .vact`);
await settle();
check('a click on it marks that row done and opens nothing', s.posts.length === from + 1 && lastPost().type === 'inbox-done' && lastPost().key === byMouse && await visible('.ibox'), { posts: s.posts.slice(from), bar: aimed.bar });
// The press left the cursor where it was, not on the button, which goes
// with its row: u takes the mark back, as above, and no key is held.
await page.mouse(5, 5, false);
await restOnNotice();
await untilUndoActs();
from = s.posts.length;
await page.key('u');
await settle();
check('... and holds no key after it: u takes the mark back, and the page holds nothing', posts('undo-thread-move', from).length === 1 && !(await page.js('slk.holding()')), { posts: s.posts.slice(from), held: await page.banner() });
// The second click of a double-click on the button marks nothing more:
// slk would refuse it over a row the first click marked ("That row does
// not wait for you…"), and the page would print that above the Inbox.
await page.mouse((before.row[0] + before.row[2]) / 2, (before.row[1] + before.row[3]) / 2, false);
await settle();
const [dx, dy] = await page.js(`(() => { const r = document.querySelector('.ilist .irow[data-key="${byMouse}"] > .vacts .vact').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: dx, y: dy });
from = s.posts.length;
await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: dx, y: dy, button: 'left', clickCount: 1 });
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: dx, y: dy, button: 'left', clickCount: 1 });
page.refusedPress('the second click of a double-click: judged by the cell');
await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: dx, y: dy, button: 'left', clickCount: 2 });
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: dx, y: dy, button: 'left', clickCount: 2 });
await settle();
check('a double-click on the Mark done button marks the row done once', posts('inbox-done', from).length === 1, s.posts.slice(from).map((p) => p.type));
await page.mouse(5, 5, false);
await restOnNotice();
await untilUndoActs();
await page.key('u');
await settle();
await page.key('G');
from = s.posts.length;
await page.key('e');
await settle();
check('e on a row that does not wait sends nothing', s.posts.length === from, s.posts.slice(from));

// e acts only on a row the reader sees: nothing over the Inbox, and the
// selected row on screen (the rule slk.ask holds a question to).
await page.key('g');
await page.key('g');
await page.key('?');
await settle();
from = s.posts.length;
await page.key('e');
await settle();
check('e under All keys marks nothing done', posts('inbox-done', from).length === 0 && await page.js("!document.querySelector('.allkeys').hidden"), s.posts.slice(from));
await page.key('Escape');
await page.size(1440, 300);
await page.js("document.querySelector('.vstream').scrollTop = 1e6");
await settle();
from = s.posts.length;
await page.key('e');
await settle();
const hint = await page.js("[...document.querySelectorAll('#hints > *')].some((h) => /Mark done/.test(h.textContent))");
await page.js("[...document.querySelectorAll('#hints > *')].find((h) => /Mark done/.test(h.textContent))?.click()");
await settle();
check('e, or its hint, on a selected row scrolled out of sight marks nothing done', posts('inbox-done', from).length === 0 && await picked() === w[0], { posts: s.posts.slice(from), picked: await picked(), hint });
await page.size(1440, 900);
await page.js("document.querySelector('.vstream').scrollTop = 0");
await settle();

// The list's keys are the list's: e in the list does nothing to the Inbox.
await page.key('h');
from = s.posts.length;
await page.key('e');
await page.key('a');
await settle();
check('with the keyboard in the list, the Inbox\'s keys do nothing', posts('inbox-done', from).length === 0 && /Columns/.test(await keyline()), s.posts.slice(from));
await page.key('l');

// A refusal says why at the top, and the Inbox stays.
const busy = 'slk is writing a message in the terminal. Send it or press Esc there first.';
state.refuse = busy;
await page.key('g');
await page.key('g');
await page.key('Enter');
await sleep(400);
check('a refused open says why at the top of the Inbox, which stays', await text('.ibox-note, .inote-top') === busy && await visible('.ibox') && lastPost().type === 'inbox-open', await text('.inote-top'));
// The open would have moved the keys; refused in place, it moved
// nothing: nothing holds (page.js, chosen).
check('... and, slk\'s place as it was, holds nothing', !(await page.js('slk.holding()')), await page.js("document.getElementById('hints').textContent"));

// The feed again when the activity count moves while the Inbox shows.
from = s.posts.length;
state.inbox = fx('inbox.html').replace('data-activity="3"', 'data-activity="4"');
s.push('inbox');
await settle();
check('when the activity count moves while it shows, slk reads the feed again, once', posts('inbox-fetch', from).length === 1, s.posts.slice(from));
s.push('inbox');
await settle();
check('... and not when the Inbox draws again with the same count', posts('inbox-fetch', from).length === 1);

await page.size(760, 900);
await page.mouse(100, 860);
await page.shot('inbox-760.png');

// Enter opens the row's thread through slk, and the Inbox goes.
from = s.posts.length;
await page.key('g');
await page.key('g');
await page.key('Enter');
await sleep(500);
const open = lastPost();
check('Enter opens the selected row through slk: inbox-open names its workspace, conversation, thread, message and key',
  open.type === 'inbox-open' && open.team === 'T1' && open.channel === 'C1' && open.key === k[0] && open.thread === k[0].split('/')[1] && open.message !== '', open);
check('once slk has opened it, the Inbox goes', !await visible('.ibox') && !await q('#list .lrow[data-view="inbox"][data-shown]'));

// ---------- the strip over an open thread ----------
state.thread = ['C1', '20.0'];
s.push(...all);
await sleep(400);
// slk showed another thread on its own: the reader's Esc goes on there.
await page.endHold();
await page.size(1440, 900);
const strip = await page.js("(() => { const s = document.querySelector('.agent-strip'); return s && !s.hidden && { state: s.querySelector('.agent-box').dataset.state, word: s.querySelector('.agent-state').textContent, name: s.querySelector('.agent-name')?.textContent, title: s.querySelector('.agent-title')?.textContent, buttons: [...s.querySelectorAll('button')].map((b) => b.textContent) }; })()");
check('a thread whose agent waits shows the strip: its state, the agent, the title, and Reply only (no Approve or Deny)',
  JSON.stringify(strip) === JSON.stringify({ state: 'waits', word: 'Waits for you', name: 'Claude', title: 'Fix the label wrap', buttons: ['Reply i'] }), strip);
check('the strip sits between the thread\'s header and its messages', await page.js("(() => { const h = document.getElementById('head').getBoundingClientRect(), s = document.querySelector('.agent-strip').getBoundingClientRect(), m = document.querySelector('#thread article.msg').getBoundingClientRect(); return h.bottom <= s.top && s.bottom <= m.top; })()"));
await page.mouse(100, 860);
await page.shot('inbox-thread-strip-1440.png');
await page.click('.agent-strip .agent-reply');
await settle();
check('Reply puts the keyboard in the thread\'s box', await page.js("document.activeElement?.id") === 'box');
await page.js('document.activeElement.blur()');
await page.size(760, 900);
await page.shot('inbox-thread-strip-760.png');

// A 40-character agent name and a 120-character task with markup keep
// the strip one line, cut with an ellipsis where the state and Reply are
// whole, with clear room between it and the thread under it.
state.agents = fx('agents-long.html');
s.push('agents');
await sleep(400);
for (const w of [1440, 760]) {
  await page.size(w, 900);
  await sleep(200);
  const g = await page.js(`(() => {
    const strip = document.querySelector('.agent-strip'), box = strip.querySelector('.agent-box'), b = box.getBoundingClientRect();
    const mids = [...box.children].map((el) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; });
    const cut = (sel) => { const el = box.querySelector(sel); return el.scrollWidth > el.clientWidth; };
    const whole = (sel) => { const el = box.querySelector(sel), r = el.getBoundingClientRect(); return el.scrollWidth <= el.clientWidth && r.left >= b.left && r.right <= b.right; };
    return { oneLine: Math.max(...mids) - Math.min(...mids) <= 2, nameCut: cut('.agent-name'), titleCut: cut('.agent-title'),
      word: box.querySelector('.agent-state').textContent, wordWhole: whole('.agent-state'), replyWhole: whole('.agent-reply'),
      title: box.querySelector('.agent-title').textContent,
      gap: Math.round(document.getElementById('stream').getBoundingClientRect().top - strip.getBoundingClientRect().bottom) };
  })()`);
  check(`(${w}) a long name and task keep the strip one line, the name and the task cut, "Waits for you" and Reply whole`,
    g.oneLine && g.nameCut && g.titleCut && g.word === 'Waits for you' && g.wordWhole && g.replyWhole, g);
  check(`(${w}) ... the task reads as plain text`, g.title === 'New skill: kiosk-label-wrap (asked by @rowan): cut the longest Harbor Loop labels to two lines on tiny kiosks', g.title);
  check(`(${w}) ... and the thread starts at least 10px under the strip`, g.gap >= 10, g);
  if (w === 1440) {
    const p = await page.js(`(() => { const pill = document.getElementById('c-20.0').querySelector('.agent-pill'), body = pill.closest('.body').getBoundingClientRect(), t = pill.querySelector('.agent-title');
      return { right: Math.round(pill.getBoundingClientRect().right), edge: Math.round(body.right), cut: t.scrollWidth > t.clientWidth }; })()`);
    check('(1440) the channel\'s pill with the long task keeps inside its message, the task cut', p.right <= p.edge && p.cut, p);
  }
  await page.mouse(100, 860);
  await page.shot(`inbox-thread-strip-long-${w}.png`);
}
state.agents = fx('agents.html');
s.push('agents');
await page.size(1440, 900);
state.thread = ['C1', '12.0'];
s.push(...all);
await sleep(400);
check('a thread with no agent has no strip', !await visible('.agent-strip'));
state.thread = null;
s.push(...all);
await sleep(300);
// slk changed the thread on its own: the reader's Esc goes on.
await page.endHold();

// ---------- a click on a row, and the empty Inbox ----------
await page.size(1440, 900);
state.inbox = fx('inbox.html');
s.push('inbox');
await page.click('#list [data-view="inbox"]');
await settle();
// A mention in a row's text is a chip there, with no card to open: a
// click on it is a click on the row.
await page.click('.ilist .irow[data-key="C2/"] .body .mention');
await sleep(400);
check("a click on a mention in a row's text opens the row through slk", lastPost().type === 'inbox-open' && lastPost().key === 'C2/', lastPost());
await page.click('#list [data-view="inbox"]');
await settle();
await page.click('.ilist .irow[data-channel="D1"] .where');
await sleep(400);
check('a click on a conversation\'s row opens it through slk, with no thread', lastPost().type === 'inbox-open' && lastPost().channel === 'D1' && lastPost().thread === '' && lastPost().key === 'D1/', lastPost());
check('... and the Inbox goes once slk has', !await visible('.ibox'));
check('... and the click throws nowhere: views.js leaves a cover\'s rows to the cover', page.scriptErrors().length === 0, page.scriptErrors());

state.inbox = fx('inbox-empty.html');
s.push('inbox');
await page.click('#list [data-view="inbox"]');
await settle();
check('the empty Inbox says what would show there', /^Nothing waits for you, no agent is working and nothing is new\./.test(await text('.ilist .empty') || '') && await text('.vhead .count') === null, await text('.ilist .empty'));
await page.key('l');
await page.key('j');
check('in the empty Inbox the key line offers Back only', !/Move|Mark done/.test(await keyline()) && /Back/.test(await keyline()), await keyline());
await page.mouse(100, 860);
await page.shot('inbox-empty-1440.png');
await page.size(760, 900);
await page.shot('inbox-empty-760.png');
await page.key('Escape');
await settle();
// In the t3 look the pinned sidebar's rule titles the Slack view (slk's
// pinned.TabTitle, lib.mjs's stub serving a day of pinned threads).
const convTitle = t3 ? await page.js("document.querySelector('#pinned .pn')?.dataset.titleSlack") : '#kiosk-app';
check('Esc goes back to the conversation, and the page is titled for it again', !await visible('.ibox') && await visible('#chan-stream') && await page.js('document.title') === convTitle, await page.js('document.title'));

check('no script errors', page.scriptErrors().length === 0, page.scriptErrors());
done();
