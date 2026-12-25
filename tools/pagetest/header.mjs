// The headers' live lines and slk's commands: the live lines above the
// boxes (live.js), a person's status after their name (status.css), and
// the star and the ⋯ menu on the two headers (header.js). Run on
// lib.mjs's stub and headless Chrome; every person, app and message is
// invented.
//
//   node tools/pagetest/header.mjs   (tools/page-test.sh runs every check)
import { stub, browser, check, done, sleep, esc, clipboardOf, confirmed, confirms, lookOf } from './lib.mjs';

// ---------- the stub slk ----------
// msgs: [ts, uid, who, time, ampm, bodyHTML] as internal/gui renders them.
const state = {
  team: 'T1', channel: 'C1', chan: 'kiosk-app', topic: 'Releases and field reports for the rental kiosk app', self: 'U9',
  chanMsgs: [
    ['10.0', 'U1', 'Ines Okafor', '9:41', 'AM', '<p>Kiosks at <strong>Dockside</strong> lose queued rentals when they are offline for more than ten minutes.</p>'],
    ['11.0', 'U2', 'Rowan Ashby', '10:06', 'AM', '<p>Please try a card payment and a pass scan before Friday.</p>'],
    ['12.0', 'U3', 'Dockhand', '11:30', 'AM', '<p>Build <strong>4.8.2-rc1</strong> passed: 212 tests ran and none failed.</p>'],
    ['13.0', 'U2', 'Rowan Ashby', '11:42', 'AM', "<p>Thanks. I'll put rc1 on the Harbor Loop kiosks this afternoon.</p>"],
  ],
  open: false, ts: '10.0',
  threadMsgs: [
    ['10.0', 'U1', 'Ines Okafor', '9:41', 'AM', '<p>Kiosks at <strong>Dockside</strong> lose queued rentals when they are offline for more than ten minutes.</p>'],
    ['10.1', 'U2', 'Rowan Ashby', '9:58', 'AM', '<p>I can reproduce it. The queue is dropped when the app restarts.</p>'],
    ['10.2', 'U9', 'Sam Reyes', '10:12', 'AM', '<p>Asked Pilot to look into the restart path.</p>'],
  ],
  live: { channel: '', thread: '', liveThread: '10.0' },
  outcomes: [],
  // The commands part (once set), the hidden part, and slk's answer to
  // each action by its type and command name: [state, reason].
  commands: null, starred: false, agent: false, saved: '',
  herdr: true, // slk runs in a herdr pane: the thread's entry says so
  hidden: null,
  answers: {},
};

// Rowan Ashby has a status, as internal/gui draws it after the name.
const statusOf = { U2: '<span class="pstatus" role="img" title="Riding the Harbor Loop" aria-label="Riding the Harbor Loop">🚲</span>' };
function msgHTML([ts, uid, who, t, ap, body], cont, prefix) {
  const cls = ['msg', cont && 'cont', uid === state.self && 'own'].filter(Boolean).join(' ');
  return `<article class="${cls}" id="${prefix}${esc(ts)}"><time class="time">${t}${cont ? '' : `<span class="ampm">${ap}</span>`}</time><div class="main">${cont ? '' : `<div class="who"><span class="name">${esc(who)}</span>${statusOf[uid] || ''}</div>`}<div class="body">${body}</div></div></article>`;
}
const parts = {
  head() {
    if (!state.open) return '<div class="head-in" data-title="slk"><span class="chan">slk</span></div>';
    return `<div class="head-in" data-title="Thread in #${esc(state.chan)}"><span class="where">#${esc(state.chan)}</span><span class="chan">Thread from ${esc(state.threadMsgs[0][2])}</span><span class="count">${state.threadMsgs.length - 1} replies</span></div>`;
  },
  thread() {
    if (!state.open) return '<div class="msgs" data-team="" data-thread=""><p class="empty">No thread is open in slk. Open one and it shows here.</p></div>';
    return `<div class="msgs" data-team="${state.team}" data-thread="${esc(state.channel + '/' + state.ts)}">` + state.threadMsgs.map((m, i) => msgHTML(m, false, 'm-')).join('') + '</div>';
  },
  box() {
    if (!state.open) return '<div data-thread=""></div>';
    return `<div data-team="${state.team}" data-thread="${esc(state.channel + '/' + state.ts)}" data-draft="" data-blocked="" data-also="Also send to #${esc(state.chan)}"></div>`;
  },
  'channel-head'() {
    return `<div class="head-in" data-title="#${esc(state.chan)}"><span class="chan"><span class="hash">#</span>${esc(state.chan)}</span><span class="topic" title="${esc(state.topic)}">${esc(state.topic)}</span></div>`;
  },
  channel() {
    return `<div class="msgs" data-team="${state.team}" data-thread="${state.channel}/">` + state.chanMsgs.map((m, i) => msgHTML(m, i > 0 && state.chanMsgs[i - 1][1] === m[1], 'c-')).join('') + '</div>';
  },
  'channel-box'() {
    return `<div data-team="${state.team}" data-thread="${state.channel}/" data-draft="" data-blocked="" data-placeholder="Message #${esc(state.chan)}"></div>`;
  },
  outcomes() {
    return '<div>' + state.outcomes.map(([id, st, why, copied]) => `<i data-id="${esc(id)}" data-state="${st}"${copied ? ` data-copied="${esc(copied)}"` : ''}>${esc(why || '')}</i>`).join('') + '</div>';
  },
  live() {
    const l = state.live;
    return `<div class="live"><p data-place="${state.team} ${state.channel}/">${esc(l.channel)}</p><p data-place="${state.team} ${state.channel}/${l.liveThread}">${esc(l.thread)}</p></div>`;
  },
  commands() {
    if (!state.commands) return undefined;
    const saved = state.saved ? ` data-saved="S1x" data-saved-name="${esc(state.saved)}"` : '';
    const thread = state.open ? `<i data-col="thread" data-place="${state.team} ${state.channel}/${state.ts}" data-where="in #${esc(state.chan)}"${state.agent ? ' data-agent="1"' : ''}${state.herdr ? ' data-herdr="1"' : ''}></i>` : '';
    return `<div data-workspace="Tidewater Bikes"${saved}><i data-col="channel" data-place="${state.team} ${state.channel}/" data-where="in #${esc(state.chan)}"${state.starred ? ' data-starred="1"' : ''}></i>${thread}</div>`;
  },
  hidden() {
    if (!state.hidden) return undefined;
    return `<div data-team="${state.team}">` + state.hidden.map(([a, ch, who, where]) => `<i data-author="${a}" data-channel="${ch}" data-who="${esc(who)}" data-where="${esc(where)}"></i>`).join('') + '</div>';
  },
};

const AGENT_MOVED = "This thread's agent mark changed in slk. The menu shows it now.";
// action answers as slk would: 202, then the outcome planned for its
// type (done by default), and the commands part after what it changed.
function action(b, res) {
  res.statusCode = 202;
  res.end();
  if (b.type === 'hidden-list') return;
  let answer = state.answers[b.type + (b.name ? ' ' + b.name : '')] || ['done', ''];
  // slk refuses :agent when the mark is not the one the page's menu
  // showed (pageAgent), in its words.
  if (b.name === 'agent' && b.marked !== state.agent) answer = ['refused', AGENT_MOVED];
  state.outcomes.push([b.id, ...answer]);
  if (b.type === 'star' && answer[0] === 'done') state.starred = b.starred;
  if (b.name === 'agent' && answer[0] === 'done') state.agent = !state.agent;
  if (b.name === 'save-thread') state.saved = 'slk-thread-kiosk-app.md';
  setTimeout(() => slk.push('outcomes', 'commands'), 30);
}

const slk = await stub({ part: (n) => parts[n]?.(), parts: Object.keys(parts), action });
const tab = await browser({ width: 760, height: 900 });
const { js, shot, size } = tab;
const settle = () => sleep(250);

// liveOf is a column's line: its text, whether it shows, and whether it
// sits over its stream (not in the layout) right above its box.
const liveOf = (col) => js(`(() => {
  const l = document.querySelector('${col} .dock .live-line');
  if (!l) return null;
  const box = l.closest('.dock').querySelector('.box').getBoundingClientRect();
  const r = l.getBoundingClientRect();
  return { text: l.textContent, shown: !l.hidden && r.height > 0, above: Math.round(box.top - r.bottom), absolute: getComputedStyle(l).position === 'absolute' };
})()`);
// streamBox is a column's stream's height and the box's top: a line must
// move neither.
const streamBox = (col) => js(`(() => { const s = document.querySelector('${col} .stream'); return [s.clientHeight, Math.round(document.querySelector('${col} .dock').getBoundingClientRect().top)]; })()`);

await size(760, 900);
await tab.open(slk.url);

// ---------- the conversation's line ----------
let L = await liveOf('#col-chan');
check('no line while nobody types', L && !L.shown && L.text === '', L);
const before = await streamBox('#col-chan');
state.live.channel = 'Ada is typing... · Atlas is working...';
slk.push('live');
await settle();
L = await liveOf('#col-chan');
check('someone typing shows in the words slk gives, just above the box', L.shown && L.text === 'Ada is typing... · Atlas is working...' && L.above >= 0 && L.above <= 12 && L.absolute, L);
check('the line moves neither the messages nor the box', JSON.stringify(await streamBox('#col-chan')) === JSON.stringify(before), { before, after: await streamBox('#col-chan') });
await shot('live-760-channel.png');
state.live.channel = '';
slk.push('live');
await settle();
check('the line goes when slk drops it', !(await liveOf('#col-chan')).shown, await liveOf('#col-chan'));

// ---------- the thread's line ----------
state.open = true;
state.live.thread = 'Pilot is reading the restart path';
slk.push('head', 'thread', 'box', 'live');
await settle();
L = await liveOf('#col-main');
check("an app's status shows above the thread's box", L.shown && L.text === 'Pilot is reading the restart path' && L.above >= 0 && L.above <= 12, L);
await shot('live-760-thread.png');
state.live.liveThread = '99.0';
slk.push('live');
await settle();
check("a status for another thread does not show over this one", !(await liveOf('#col-main')).shown, await liveOf('#col-main'));
state.live.liveThread = '10.0';
state.live.channel = 'Ada is typing...';
slk.push('live');
await size(1440, 900);
await settle();
check('at 1440 both columns carry their own line', (await liveOf('#col-chan')).text === 'Ada is typing...' && (await liveOf('#col-main')).text === 'Pilot is reading the restart path', [await liveOf('#col-chan'), await liveOf('#col-main')]);
await shot('live-1440.png');

// ---------- slk's commands on the headers ----------
// posted is what the page posted but the box's own: its writes, and its
// asks of how a text will read (draft-preview, a read: box.js asks as he
// types).
const posted = () => slk.posts.filter((p) => !['write', 'seen', 'draft', 'draft-preview'].includes(p.type));
const last = () => posted().at(-1);
const has = (p, want) => !!p && Object.entries(want).every(([k, v]) => p[k] === v);
const keyline = () => js(`[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))`);
const menuItems = () => js(`[...document.querySelectorAll('.cmd-menu:not([hidden]) .cmd-item')].map((e) => (e.children.length ? [...e.children].map((c) => c.textContent.trim()).join(' ') : e.textContent.trim()) + (e.disabled ? ' (off)' : ''))`);
const noteOf = (col) => js(`(() => { const n = document.querySelector('${col} .cmd-note'); return n && { text: n.textContent, kind: n.dataset.kind, link: n.querySelector('a')?.getAttribute('href') || '' }; })()`);
// The ⋯ button opens a header's menu; slk's ":" opens its command line
// (cmdline.mjs).
// The reader's own clicks (page.asReader): what they open may take the cursor.
const openMenu = (head) => tab.asReader(`document.querySelector('${head} .cmd-more').click()`);
const clickItem = (start) => tab.asReader(`[...document.querySelectorAll('.cmd-menu .cmd-item')].find((e) => e.textContent.trim().startsWith(${JSON.stringify(start)}))?.click()`);

state.open = false;
state.live.channel = '';
slk.push('head', 'thread', 'box', 'live');
await size(760, 900);
await settle();
// slk opened and closed the thread on its own, which moved its place:
// the keys hold, and the reader goes on.
await tab.endHold();
const headBefore = await js(`document.querySelector('#chan-head').getBoundingClientRect().height`);
state.commands = true;
slk.push('commands');
await settle();
const head = await js(`(() => {
  const h = document.querySelector('#chan-head .head-in');
  const kids = [...h.children].map((e) => e.className);
  const color = (s) => getComputedStyle(h.querySelector(s)).color;
  return { kids, height: document.querySelector('#chan-head').getBoundingClientRect().height, star: h.querySelector('.cmd-star')?.getAttribute('aria-pressed'), starLabel: h.querySelector('.cmd-star')?.getAttribute('aria-label'), quiet: color('.cmd-star') !== color('.chan') && color('.cmd-more') !== color('.chan') };
})()`);
check("the conversation's header has the star after the name and the menu at the right", JSON.stringify(head.kids) === JSON.stringify(['chan', 'cmd-btn cmd-star cmd-ctl', 'topic', 'cmd-btn cmd-more cmd-ctl']), head);
check('the header keeps its height, and the star and menu are quieter than the name', head.height === headBefore && head.quiet, { headBefore, head });
check('an unstarred conversation shows the outline star, labelled', head.star === 'false' && head.starLabel === 'Star this conversation', head);
// A topic too long for the header is cut with …: its tooltip is the
// whole topic.
{
  const short = state.topic;
  state.topic = 'Releases, bugs and field reports for the rental kiosk app, and who is on call for the kiosks this week';
  slk.push('channel-head');
  await size(760, 600);
  const topic = await js(`(() => { const t = document.querySelector('#chan-head .topic'); return { cut: t.scrollWidth > t.clientWidth, title: t.title }; })()`);
  check('a topic too long for the header is cut there, and its tooltip is the whole topic', topic.cut && topic.title === state.topic, topic);
  await shot('head-topic-760x600.png');
  await size(1440, 900);
  await shot('head-topic-1440.png');
  state.topic = short;
  slk.push('channel-head');
  await size(760, 900);
}

await tab.click('#chan-head .cmd-star');
await settle();
check('a click on the star asks slk to star the conversation it names', has(last(), { type: 'star', team: 'T1', channel: 'C1', thread: '', message: '', starred: true }), last());
check('the star fills once slk says so', (await js(`document.querySelector('#chan-head .cmd-star').getAttribute('aria-pressed')`)) === 'true');
state.answers.star = ['failed', 'Slack did not change the star (not_allowed).'];
// The star turned from Star to Unstar under the resting pointer: a click
// within 400 ms of that is refused (page.js, a click after the page
// moved under the pointer), so the reader's next click comes after.
await sleep(450);
await tab.click('#chan-head .cmd-star');
await settle();
let N = await noteOf('#col-chan');
check("Slack's refusal shows under the header, and the star stays as Slack has it", N.text === 'Slack did not change the star (not_allowed).' && N.kind === 'failed' && has(last(), { type: 'star', starred: false }) &&
  (await js(`document.querySelector('#chan-head .cmd-star').getAttribute('aria-pressed')`)) === 'true', { N, last: last() });

await openMenu('#chan-head');
await settle();
let items = await menuItems();
check('⋯ opens the conversation\'s menu, each command with its key', JSON.stringify(items) === JSON.stringify([
  'Unstar this conversation', 'Copy the huddle link H', 'Select a message to hide its author :suppress (off)', 'Show hidden people… :suppressed', 'Show marks… :marks', 'Pins p', 'Bookmarks B', 'Reload connections Ctrl+R',
]), items);
check('while it is open the key line names its keys', JSON.stringify(await keyline()) === JSON.stringify(['↑↓ Move', '↵ Run', 'Esc Close']), await keyline());
await shot('commands-760-menu.png');
await tab.key('H');
await settle();
check("H in the menu copies the conversation's huddle link through slk, and closes it", has(last(), { type: 'command', name: 'huddle', team: 'T1', channel: 'C1', thread: '' }) &&
  (await js(`document.querySelector('.cmd-menu').hidden`)), last());
// slk gives the page the link it copied (data-copied).
state.answers['command huddle'] = ['done', 'Copied huddle link.', 'https://app.slack.com/huddle/T1/C1'];
const clipboard = clipboardOf(tab);
check('(the clipboard is marked before H)', (await clipboard.mark('before H')) === 'ok', '');
await tab.key('H');
await settle();
N = await noteOf('#col-chan');
check('H works without the menu too, and a toast says what slk said', (await confirms(tab, 'Copied huddle link.')) && !N.text && posted().filter((p) => p.name === 'huddle').length === 2, { said: await confirmed(tab), N });
check('... and the link slk gave is on the clipboard', (await clipboard.read()) === 'https://app.slack.com/huddle/T1/C1', await clipboard.read());

// Hide a person: the newest message is Rowan's.
await tab.key('G');
await openMenu('#chan-head');
await settle();
check('with their message selected the menu offers to hide its author', (await menuItems()).includes("Hide Rowan Ashby's messages… :suppress"), await menuItems());
await clickItem('Hide Rowan');
await settle();
const ask = await js(`(() => { const a = document.querySelector('#c-13\\\\.0 .ask-hide'); return a && [...a.querySelectorAll('.txt b, .btn')].map((e) => e.textContent.trim().replace(/\\s+/g, ' ')); })()`);
// Only here has the focus, so its key cap is ↵ (1 answers it too).
check("the question asks where, as :suppress does, naming the person, the conversation and the workspace", JSON.stringify(ask) === JSON.stringify(['Hide Rowan Ashby’s messages?', 'Only in #kiosk-app ↵', 'Everywhere in Tidewater Bikes 2', 'Cancel Esc']), ask);
// Only here has the focus, so Enter answers it: the line says ↵ for it.
check('the key line names its answers', JSON.stringify(await keyline()) === JSON.stringify(['↵ Only here', '2 Everywhere', 'Esc Cancel']), await keyline());
const beforeAsk = posted().length;
await shot('commands-760-hide.png');
await tab.key('Escape');
await settle();
check('Esc asks nothing of slk', posted().length === beforeAsk && !(await js(`!!document.querySelector('.ask-hide')`)));
await openMenu('#chan-head');
await clickItem('Hide Rowan');
await settle();
state.answers['hide-author'] = ['done', 'Hiding Rowan Ashby everywhere.'];
await tab.key('2');
await settle();
check('2 hides the author everywhere, naming the message', has(last(), { type: 'hide-author', team: 'T1', channel: 'C1', thread: '', message: '13.0', everywhere: true }), last());
check("slk's words show in a toast", (await confirms(tab, 'Hiding Rowan Ashby everywhere.')) && !(await noteOf('#col-chan')).text, { said: await confirmed(tab), note: await noteOf('#col-chan') });

await openMenu('#chan-head');
await clickItem('Show hidden people');
await settle();
check('Hidden people asks slk for its list', has(last(), { type: 'hidden-list', team: 'T1' }), last());
state.hidden = [['U2', '', 'Rowan Ashby (U2)', 'everywhere']];
slk.push('hidden');
await settle();
check('the list shows each hidden person in slk\'s words, with a way back', JSON.stringify(await menuItems()) === JSON.stringify(['Rowan Ashby (U2), everywhere Show again']), await menuItems());
await shot('commands-760-hidden.png');
// (The t3 look's toast is a card in the corner the menu opens in. The
// slk look says it in the key line, which no menu covers.)
if ((await lookOf(tab)).look === 't3') check('the menu he opened where that toast showed took the toast away: none covers Show again', !(await confirmed(tab)).length, await confirmed(tab));
await tab.click('.cmd-rule .btn');
await settle();
check('Show again removes that rule', has(last(), { type: 'unhide-author', team: 'T1', author: 'U2', in: '' }), last());
await tab.key('Escape');
check('Esc goes back to the commands, and again closes', (await menuItems()).length === 8);
await tab.key('Escape');
check('closed', await js(`document.querySelector('.cmd-menu').hidden`));

await tab.key('r', { ctrl: true });
await settle();
check('Ctrl+R reloads slk\'s connections, as in slk', has(last(), { type: 'command', name: 'reload', team: 'T1', channel: '', thread: '' }), last());
const n = posted().length;
await tab.key('S');
await settle();
check('S in the conversation says to open a thread, as slk does, and asks nothing', posted().length === n && (await noteOf('#col-chan')).text === 'Open a thread first.', await noteOf('#col-chan'));
// The list of actions has the key's row only where it saves: in the
// thread (palette.js lists what slk.runnable() gives).
const saveRows = () => js(`slk.runnable().flatMap((p) => p.rows.filter((r) => r.label === 'Save thread as a file').map((r) => r.keys.join()))`);
let saves = await saveRows();
check('... and there the list of actions has no "Save thread as a file" row, which could only say the same', saves.length === 0, saves);
await tab.click('#col-chan textarea');
await tab.key('H');
await tab.key(':');
await settle();
check('in the box H and : are letters, not commands', posted().length === n && (await js(`document.querySelector('.cmd-menu').hidden`)), posted().slice(n));
await tab.asReader(`(() => { const t = document.querySelector('#col-chan textarea'); t.value = ''; t.dispatchEvent(new Event('input')); t.blur(); })()`);

// ---------- the thread's header ----------
// slk opens the thread on its own at 1440: the keyboard stays in the
// channel until the reader's l takes it to the thread.
await size(1440, 900);
state.open = true;
slk.push('head', 'thread', 'box', 'commands');
await settle();
await tab.endHold(); // it changed the thread beside the keys: the reader goes on
await tab.key('l');
await tab.endHold(); // his keys arrive in that thread, which he has not approved: he goes on again
const tkids = await js(`[...document.querySelector('#head .head-in').children].map((e) => e.className)`);
check("the thread's header has its menu before the close button", JSON.stringify(tkids) === JSON.stringify(['where', 'chan', 'count', 'zoom', 'cmd-btn cmd-more cmd-ctl', 'x']), tkids);
await openMenu('#head');
await settle();
items = await menuItems();
check("⋯ in the thread opens the thread's menu, with slk's thread commands", JSON.stringify(items) === JSON.stringify([
  'Mark as agent thread :agent', 'Name tab from this thread :retitle', 'Save thread as a file S', 'Copy the huddle link H',
  'Select a message to hide its author :suppress (off)', 'Show hidden people… :suppressed', 'Show marks… :marks', 'Reload connections Ctrl+R',
]), items);
await shot('commands-1440-thread-menu.png');
// A command's name in the code face sits on its label's baseline: each
// row's gap between the two, in px.
const offBase = await js(`[...document.querySelectorAll('.cmd-menu .cmd-item')].filter((b) => b.querySelector('.said')).map((b) => {
  const base = (el) => { const m = document.createElement('i'); m.style.display = 'inline-block'; el.append(m); const y = m.getBoundingClientRect().bottom; m.remove(); return y; };
  return Math.round((base(b.querySelector('.said')) - base(b.firstElementChild)) * 10) / 10;
})`);
check("a command's name sits on its label's baseline", offBase.length >= 4 && offBase.every((d) => Math.abs(d) <= 1), offBase);
// On your own message the row says why it is off, in :suppress's words.
await tab.key('Escape');
await tab.key('G');
await openMenu('#head');
await settle();
check("with your own message selected the hide row says you can't", (await menuItems()).includes("You can't hide your own messages :suppress (off)") && (await js("document.querySelector('#col-main .msg.sel')?.id")) === 'm-10.2', { items: await menuItems(), sel: await js("document.querySelector('#col-main .msg.sel')?.id") });
state.answers['command agent'] = ['done', 'Marked agent thread (@Pilot).'];
await clickItem('Mark as agent');
await settle();
check(':agent from the menu names the thread, and the mark the menu showed', has(last(), { type: 'command', name: 'agent', team: 'T1', channel: 'C1', thread: '10.0', marked: false }), last());
check("slk's answer shows in a toast", (await confirms(tab, 'Marked agent thread (@Pilot).')) && !(await noteOf('#col-main')).text, { said: await confirmed(tab), note: await noteOf('#col-main') });
await openMenu('#head');
await settle();
check('the menu then offers to unmark it', (await menuItems())[0] === 'Unmark agent thread :agent', await menuItems());
state.answers['command agent'] = ['done', 'Unmarked agent thread.'];
await tab.key('Enter');
await settle();
check('... and the unmark says the menu showed it marked', has(last(), { type: 'command', name: 'agent', marked: true }), last());
saves = await saveRows();
check('with the keyboard in the thread the list of actions has the "Save thread as a file" row, once, with its key S', JSON.stringify(saves) === JSON.stringify(['S']), saves);
await tab.key('S');
await settle();
await settle();
N = await noteOf('#col-main');
check('S saves the thread through slk, and the page offers the file', has(posted().filter((p) => p.name === 'save-thread').at(-1), { type: 'command', thread: '10.0' }) &&
  N.text === 'Saved slk-thread-kiosk-app.md. Download' && N.link === 'saved/S1x', N);
await openMenu('#head');
await settle();
check('the menu offers the saved file too', (await menuItems()).includes('Download slk-thread-kiosk-app.md'), await menuItems());
await tab.key('Escape');

// An open menu is not drawn again: when slk changes the star or the mark
// while it is open, a row still says what it said, and his Enter on it
// asks for what the row said. Each beside the same with nothing changed.
// menuOpen is whether the menu shows.
const menuOpen = () => js(`!document.querySelector('.cmd-menu').hidden`);
const staleRow = async (head, change) => {
  await openMenu(head);
  await settle();
  const drawn = (await menuItems())[0];
  if (change) {
    change();
    slk.push('commands');
    await settle();
  }
  const shown = (await menuItems())[0];
  const n = posted().length;
  await tab.key('Enter');
  const closedAtOnce = !(await menuOpen());
  await settle();
  return { drawn, shown, sent: posted().slice(n), closedAtOnce, open: await menuOpen() };
};
// The thread is unmarked (the unmark above was done).
state.answers['command agent'] = ['done', 'Marked agent thread (@Pilot).'];
let R = await staleRow('#head', null);
check('with nothing changed in the open menu, his Enter on Mark as agent thread marks the thread', R.drawn === 'Mark as agent thread :agent' && R.sent.length === 1 && has(R.sent[0], { type: 'command', name: 'agent', marked: false }) && !R.open && state.agent, { R, agent: state.agent });
R = await staleRow('#head', () => { state.agent = false; });
N = await noteOf('#col-main');
check("slk unmarks the thread while his menu shows Unmark agent thread: his Enter asks to unmark it as the row said, the menu closes at once, and slk's refusal shows under the header",
  R.drawn === 'Unmark agent thread :agent' && R.shown === R.drawn && R.sent.length === 1 && has(R.sent[0], { type: 'command', name: 'agent', marked: true }) && R.closedAtOnce && !R.open && N.text === AGENT_MOVED && !state.agent, { R, N, agent: state.agent });
await openMenu('#head');
await settle();
check('... and the menu opened again shows the mark slk has', (await menuItems())[0] === 'Mark as agent thread :agent', await menuItems());
await tab.key('Escape');
// slk in no herdr pane (slk gui): the menu leaves out the two items that
// could only refuse there (cmdline.mjs: typed, they still go to slk).
state.herdr = false;
slk.push('commands');
await settle();
await openMenu('#head');
await settle();
items = await menuItems();
check('with slk in no herdr pane the thread menu leaves out Mark as agent thread and Name tab from this thread', items[0] === 'Save thread as a file S' && !items.some((i) => i.includes(':agent') || i.includes(':retitle')), items);
await tab.key('Escape');
state.herdr = true;
slk.push('commands');
await settle();
// The conversation is starred (the star's first click above was done).
state.answers.star = ['done', ''];
R = await staleRow('#chan-head', null);
check('with nothing changed in the open menu, his Enter on Unstar this conversation unstars it', R.drawn === 'Unstar this conversation' && R.sent.length === 1 && has(R.sent[0], { type: 'star', channel: 'C1', starred: false }) && !R.open && !state.starred, { R, starred: state.starred });
R = await staleRow('#chan-head', () => { state.starred = true; });
check('slk stars the conversation while his menu shows Star this conversation: his Enter asks for it starred, as the row said, and the menu closes at once',
  R.drawn === 'Star this conversation' && R.shown === R.drawn && R.sent.length === 1 && has(R.sent[0], { type: 'star', channel: 'C1', starred: true }) && R.closedAtOnce && !R.open && state.starred, { R, starred: state.starred });
// The header's star reads slk's entry at the click, where a menu row keeps
// what it showed: slk draws the star again in the commit that changes it,
// so what it shows and what a click asks agree. slk unstars the
// conversation by itself: the star shows it at once, and a click (after
// the page's still time) asks for it starred.
state.starred = false;
slk.push('commands');
await settle();
const starShown = await js(`[document.querySelector('#chan-head .cmd-star').getAttribute('aria-pressed'), document.querySelector('#chan-head .cmd-star').getAttribute('aria-label')]`);
await sleep(450);
const beforeStar = posted().length;
await tab.click('#chan-head .cmd-star');
await settle();
check('slk unstars the conversation by itself: the header\'s star shows it at once, and a click asks for it starred', starShown[0] === 'false' && starShown[1] === 'Star this conversation' && posted().length === beforeStar + 1 && has(last(), { type: 'star', channel: 'C1', starred: true }), { starShown, sent: posted().slice(beforeStar) });
const st = await js(`(() => { const s = document.querySelector('#m-10\\\\.1 .who .pstatus'); return s && [s.textContent, s.getAttribute('aria-label'), Math.round(s.getBoundingClientRect().height)]; })()`);
check("a person's status shows after their name, its words as its label", st && st[0] === '🚲' && st[1] === 'Riding the Harbor Loop', st);
await shot('commands-1440.png');
// slk turns the star while his button is down on it. The star stays in
// the page through slk's commit (header.js: the marks leave it where it
// is), and it is another control than the one he pressed (its identity:
// pressed or not, its label), under the cursor his press put on it. So
// his release is refused: at the mouseup the control under the pointer
// is not the one his press aimed at (page.js, releasedOffAim and isAim),
// so no click reaches the star, nothing is sent, and the page says "The
// page moved. Click again." once (read at slk.toast: each look shows
// it its own way). The press is 6 px right of the star's centre, where the row
// above clicked: a press at that same point inside half a second would
// be the next click of a multi-click (page.js, nextClickOf), which the
// page refuses at its start once the star changed in between.
{
  const xy = await js(`(() => { const b = document.querySelector('#chan-head .cmd-star'); window.__star = b; window.__starClicks = 0; b.addEventListener('click', () => window.__starClicks++); const r = b.getBoundingClientRect(); return [Math.round(r.left + r.width / 2) + 6, Math.round(r.top + r.height / 2)]; })()`);
  const shownWas = await js(`window.__star.getAttribute('aria-pressed')`);
  const n = posted().length;
  await js(`(() => { window.__said = []; const t = slk.toast; slk.toast = (x, k) => (window.__said.push(String(x)), t.call(slk, x, k)); return 0; })()`);
  await tab.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: xy[0], y: xy[1] });
  await tab.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: xy[0], y: xy[1], button: 'left', clickCount: 1 });
  state.starred = shownWas !== 'true';
  slk.push('commands');
  await settle();
  const turned = await js(`[document.querySelector('#chan-head .cmd-star') === window.__star, window.__star.getAttribute('aria-pressed')]`);
  await tab.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: xy[0], y: xy[1], button: 'left', clickCount: 1 });
  await settle();
  const end = await js(`({ clicks: window.__starClicks, said: window.__said })`);
  check('slk turns the star while his button is down on it: the same button shows the new state, and his release is refused (no click on the star, nothing sent, "The page moved. Click again." once)',
    turned[0] && turned[1] === String(shownWas !== 'true') && end.clicks === 0 && posted().length === n && JSON.stringify(end.said) === JSON.stringify(['The page moved. Click again.']), { shownWas, turned, sent: posted().slice(n), end });
  // The star as it was, for the rows and pictures below.
  state.starred = shownWas === 'true';
  slk.push('commands');
  await settle();
}
await size(760, 900);
await settle();
await shot('status-760-thread.png');

check('no script errors', tab.scriptErrors().length === 0, tab.scriptErrors());
done();
