// Typing is never turned into page keys (page.js, "Typing is never
// turned into page keys"): the reader types in a box, slk changes what
// is under it (a view, a thread, a column at each width, every part slk
// can swap, a thread, conversation or workspace switch), and the reader
// types on and presses Enter. Nothing may be posted but the reader's own
// text to the box's own target, and no text typed after the change may
// reach another target; while the page holds the keys, its key line
// shows only the hold, and after Esc the hints again. The parts come from the server's own list
// (internal/gui/*.go), so a part added there is walked here too.
import fs from 'node:fs';
import path from 'node:path';
import { stub, browser, check, done, sleep, esc, fixture, here } from './lib.mjs';

// The server's parts: every `partX = "name"` in internal/gui.
const gui = path.resolve(here, '../../internal/gui');
const serverParts = [...new Set(fs.readdirSync(gui).filter((f) => f.endsWith('.go') && !f.endsWith('_test.go'))
  .flatMap((f) => [...fs.readFileSync(path.join(gui, f), 'utf8').matchAll(/\bpart\w+\s*=\s*"([^"]+)"/g)].map((m) => m[1])))].sort();
check('the server names its parts', serverParts.length > 20 && serverParts.includes('box') && serverParts.includes('thread'), serverParts);

const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const nothread = (n) => read('merged', 'nothread', n);
const msg = (id, who, text) => `<article class="msg" id="${id}"><time class="time" title="Today">9:00<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">${esc(who)}</span></div><div class="body"><p>${esc(text)}</p></div></div></article>`;
const THREADS = { '1.0': ['Owen Pike', 'Can someone check the dock lights?'], '2.0': ['Rafa Linde', 'Who has the spare key for the kiosk?'] };
const base = () => ({ team: 'T1', conv: 'C1', thread: '1.0', view: '', override: {}, outcomes: [] });
let state = base();
const views = {
  'view-activity': () => read('views', 'view-activity.html'),
  'view-threads': () => read('views', 'view-threads.html'),
  'view-drafts': () => read('views', 'view-drafts.html'),
  'view-apphome': () => read('apps', 'apphome.html'),
};
// drawn is what slk draws in a part now; slkDraws is what it could draw
// in one it shows nothing in here.
const drawn = {
  list: () => nothread('list.html'),
  'channel-head': () => nothread('channel-head.html'),
  channel: () => (state.view ? '<div class="msgs" data-team="" data-thread=""><p class="empty">slk is showing a view.</p></div>'
    : state.team === 'T1' && state.conv === 'C1' ? nothread('channel.html')
      : `<div class="msgs" data-team="${state.team}" data-thread="${state.conv}/">${msg('c-9.0', 'Mei-Lin Castell', 'The launch list is pinned.')}</div>`),
  'channel-box': () => `<div data-team="${state.team}" data-thread="${state.conv}/" data-draft="" data-blocked="" data-placeholder="Message #${state.conv}"></div>`,
  head: () => (state.thread ? `<div class="head-in" data-title="Thread"><span class="where">#kiosk-app</span><span class="chan">Thread from ${esc(THREADS[state.thread][0])}</span></div>` : nothread('head.html')),
  thread: () => (state.thread ? `<div class="msgs" data-team="${state.team}" data-thread="${state.conv}/${state.thread}">${msg(`m-${state.thread}`, ...THREADS[state.thread])}</div>` : nothread('thread.html')),
  box: () => (state.thread ? `<div data-team="${state.team}" data-thread="${state.conv}/${state.thread}" data-draft="" data-hold="" data-acks="" data-blocked="" data-also="Also send to #kiosk-app"></div>` : nothread('box.html')),
  outcomes: () => '<div>' + state.outcomes.map(([id, st]) => `<i data-id="${esc(id)}" data-state="${st}"></i>`).join('') + '</div>',
  links: () => nothread('links.html'),
  // The Inbox (inbox.js), drawn once the reader opens it.
  inbox: () => read('inbox', 'inbox.html'),
  ...Object.fromEntries(Object.entries(views).map(([n, f]) => [n, () => (state.view === n ? f() : '')])),
};
const slkDraws = {
  form: () => read('apps', 'form.html'),
  apptabs: () => read('apps', 'apptabs.html'),
  shortcuts: () => read('apps', 'shortcuts.html'),
  gone: () => nothread('gone.html'),
  pinned: () => read('pinned', 'day.html'),
  // P1.5: the picker's preview of the thread under its cursor.
  'thread-preview': () => read('picker', 'preview-0.html'),
  // P1.6: the open thread's state (threadstate.js), slk's part for the
  // thread these checks show: its controls in the header, its sentence.
  'thread-state': () => read('threadstate', 'agent-waits', 'thread-state.html').replace(/data-team="[^"]*" data-thread="[^"]*"/, `data-team="${state.team}" data-thread="${state.conv}/${state.thread}"`),
  // The Claude Code panel (session.js): slk's session part for the
  // thread these checks show, a card open.
  session: () => read('session', 'asks', 'session.html').replace(/data-team="[^"]*" data-thread="[^"]*"/, `data-team="${state.team}" data-thread="${state.conv}/${state.thread}"`),
  workspaces: () => '<div class="wss"><button type="button" class="wsrow" tabindex="-1" data-team="T1" data-key="1" aria-current="true"><span class="ini">TB</span><span class="nm">Tidewater Bikes</span><kbd>1</kbd></button><button type="button" class="wsrow" tabindex="-1" data-team="T2" data-key="2"><span class="ini">HL</span><span class="nm">Harbor Loop</span><kbd>2</kbd></button></div>',
  ...views,
};
const partNow = (n) => (n in state.override ? state.override[n] : drawn[n]?.() ?? '');

const s = await stub({
  part: partNow,
  parts: [...new Set([...serverParts, ...Object.keys(drawn)])],
  action(b, res) {
    res.statusCode = 202;
    res.end();
    if (b.type === 'draft' || b.type === 'look') return;
    state.outcomes.push([b.id, 'pending']);
    s.push('outcomes');
  },
  other(n, req, res) {
    if (n === 'themes') return false; // no theme files: the built-in themes
    res.setHeader('Content-Type', 'application/json');
    res.end(n.startsWith('emoji') ? '{"used":0,"emoji":[]}' : '{"team":"T1","rows":[]}');
    return true;
  },
});
const page = await browser({ width: 1440, height: 900 });
const { js } = page;
const until = async (fn, ms = 4000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
const typeKeys = async (t) => { for (const c of t) await page.key(c); };
const BOX = { reply: '#box', channel: '#col-chan textarea' };

// lineNow is the key line as drawn: each item's class, text, place and
// whether it is cut; and the hold's banner: its text, its box, whether
// anything in it is cut, and whether it spans the column it lies over.
const lineNow = () => js(`(() => {
  const items = [...document.getElementById('hints').children].map((el) => {
    const r = el.getBoundingClientRect();
    return { cls: el.className, text: el.textContent.trim().replace(/\\s+/g, ' '), shape: !!el.querySelector('svg'), left: r.left, right: r.right, cut: el.scrollWidth > el.clientWidth + 1 };
  });
  const b = document.getElementById('held');
  const r = b && !b.hidden ? b.getBoundingClientRect() : null;
  // The column it lies over, the whole width of it: the thread's when the
  // part it names is the thread, else the conversation's while it shows.
  const shows = (id) => document.getElementById(id).getBoundingClientRect().width > 0;
  const col = document.getElementById(b?.dataset.part === 'thread' && shows('col-main') ? 'col-main' : shows('col-chan') ? 'col-chan' : 'col-main').getBoundingClientRect();
  const span = r && r.left - col.left >= 0 && r.left - col.left <= 16 && col.right - r.right >= 0 && col.right - r.right <= 16 && r.bottom <= col.bottom;
  return { items, width: innerWidth, height: innerHeight, banner: r && { text: b.dataset.text, shown: b.innerText, part: b.dataset.part, left: r.left, right: r.right, top: r.top, bottom: r.bottom, col: [col.left, col.right], cut: b.scrollHeight > b.clientHeight + 1 || b.scrollWidth > b.clientWidth + 1, over: span, mark: !!b.querySelector('.held-mark svg') } };
})()`);
// heldLines is the key line while each hold stood, and after its Esc.
const heldLines = {};
const heldShown = [];

// walk is one cell: the page at width with state, before() (what the
// reader opens first, if anything), the reader types "abc" in box,
// change() is what slk does, then " jj" (page keys, were they no longer
// typing) and Enter.
async function walk(name, { width = 1440, box = 'reply', from = {}, before, change, shot }) {
  state = { ...base(), ...from };
  await page.size(width, 900);
  // A new tab: a reload in the same tab keeps the last cell's hold and
  // the parts he had not approved (page.js, keepHold and reloadedFrom).
  if (await js('location.protocol.startsWith("http")')) await js('sessionStorage.clear()');
  await page.open(s.url);
  const ready = await until(() => js(`(() => { const b = document.querySelector(${JSON.stringify(BOX[box])}); return !!b && !!b.getClientRects().length && !b.disabled; })()`));
  if (!ready) return check(`${name}: the box shows to type in`, false, { width, box });
  if (before) await before();
  await page.click(BOX[box]);
  await typeKeys('abc');
  await sleep(100);
  const was = { team: state.team, conv: state.conv, thread: box === 'reply' ? state.thread : '' };
  const n0 = s.posts.length;
  const pushed = await change();
  s.push(...pushed);
  await until(() => js(`(() => { const told = ${JSON.stringify(s.versions)}; return [...slk.parts].every(([n, p]) => !(n in told) || p.seen >= told[n]); })()`));
  await sleep(250);
  const holding = await js('slk.holding?.() || false');
  const during = holding ? await lineNow() : null;
  // The key line while the keys are held, as each look draws it.
  if (holding && shot) await page.shot(shot);
  await typeKeys(' jj');
  await page.key('Enter');
  await sleep(500);
  const own = (p) => p.team === was.team && p.channel === was.conv && (p.thread || '') === was.thread;
  const posts = s.posts.slice(n0).filter((p) => !['look', 'jump-list', 'complete-list', 'people-list', 'forward-list', 'emoji-list'].includes(p.type));
  // draft-preview asks slk to draw his words as they will show: like a
  // draft, it may carry them half typed, and only to the box's own target.
  const bad = posts.filter((p) => !(['reply', 'send', 'draft', 'draft-preview'].includes(p.type) && own(p) && 'abc jj'.startsWith(p.text || '') && (['draft', 'draft-preview'].includes(p.type) || p.text === 'abc jj')));
  const elsewhere = posts.filter((p) => (p.text || '').includes('j') && !own(p));
  const held = await js('slk.holding?.() || false');
  check(`${name}: no action, and no text typed after it reaches another target`, !bad.length && !elsewhere.length, { width, box, held, posts: posts.map((p) => `${p.type} ${p.team}/${p.channel}/${p.thread || ''} ${JSON.stringify(p.text ?? p.action ?? '')}`) });
  if (!during) return;
  await page.key('Escape');
  await sleep(50);
  const after = await lineNow();
  heldLines[name] = { during, after };
  const [esc] = during.items;
  const whole = (it) => it && !it.cut && it.left >= 0 && it.right <= during.width;
  const b = during.banner;
  // Drawn whole: every line of its text shows (no short form).
  const norm = (t) => t.replace(/[“”]/g, '').replace(/\s+/g, ' ').trim();
  const ok = during.items.length === 1 && esc.cls === 'held-go' && esc.text === 'Esc Go on' && whole(esc)
    && !!b && b.text.startsWith('Keys held · ') && norm(b.shown) === norm(b.text) && b.mark && !b.cut && b.over && b.left >= 0 && b.top >= 0
    && !after.banner && !after.items.some((it) => /held/.test(it.cls)) && after.items.length > 0;
  if (!ok) heldShown.push({ name, during, after });
}

// Every view slk can show in place of the conversation, from the server's parts.
for (const v of serverParts.filter((p) => p.startsWith('view-'))) {
  if (!views[v]) {
    check(`${v}: the walk can draw it`, false, 'add its fixture to views in hold.mjs');
    continue;
  }
  await walk(`typing in the channel box, slk shows ${v}`, { box: 'channel', from: { thread: '' }, shot: v === 'view-threads' ? 'hold-keyline-view-1440.png' : '', change: async () => { state.view = v; return ['list', 'channel', v]; } });
}

// A thread opening, closing and switching, at every width the frame lays out.
for (const width of [1440, 1100, 760]) {
  await walk(`at ${width}, typing in the channel box, slk opens a thread`, { width, box: 'channel', from: { thread: '' }, change: async () => { state.thread = '1.0'; return ['head', 'thread', 'box']; } });
  await walk(`at ${width}, typing in the reply box, slk closes the thread`, { width, box: 'reply', change: async () => { state.thread = ''; return ['head', 'thread', 'box']; } });
  await walk(`at ${width}, typing in the reply box, slk shows another thread`, { width, box: 'reply', shot: `hold-keyline-${width}.png`, change: async () => { state.thread = '2.0'; return ['head', 'thread', 'box']; } });
}

// The banner names a thread by its first message's words, on one line: a
// space stands where the message breaks a line (a <br>, the end of a
// paragraph, of a list item, of a line of code) and where its text holds
// a return, a newline, a tab or Unicode's line or paragraph separator.
// No two words run together.
{
  const cell = 'typing in the reply box, slk shows another thread whose first message breaks its lines';
  const body = '<p>One<br>two</p><ul><li>bolts</li><li>plugs</li></ul><div class="code"><pre><span class="l">up</span><span class="l">on</span></pre></div><p>a\rb\nc\td\u2028e\u2029f</p>';
  const first = msg('m-2.0', 'Rafa Linde', '').replace('<p></p>', body);
  await walk(cell, { box: 'reply', change: async () => { state.thread = '2.0'; state.override.thread = `<div class="msgs" data-team="T1" data-thread="C1/2.0">${first}</div>`; return ['head', 'thread', 'box']; } });
  const said = heldLines[cell]?.during.banner.text || '';
  check('the banner quotes a thread\'s first words with a space where a line broke: at a <br>, a list item, a line of code, and at \\r, \\n, a tab, U+2028 and U+2029', said.includes('“One two bolts plugs up on a b c d e f”'), said);
}

// A conversation switch and a workspace switch.
await walk('typing in the channel box, slk shows another conversation', { box: 'channel', change: async () => { state.conv = 'C2'; state.thread = ''; return ['channel-head', 'channel', 'channel-box', 'head', 'thread', 'box']; } });
await walk('typing in the reply box, slk shows another workspace', { box: 'reply', change: async () => { Object.assign(state, { team: 'T2', conv: 'C5' }); return ['list', 'channel-head', 'channel', 'channel-box', 'head', 'thread', 'box']; } });

// The Inbox open in the channel's column while the reader types in the
// reply box beside it: slk draws it again with a new row, slk moves to
// another conversation (the Inbox goes with it), or another thread.
const openInbox = async () => {
  await page.asReader("(slk.list?.leave(), slk.ownViews.inbox(), slk.focusColumn(document.getElementById('channel')))");
  await until(() => js("document.querySelectorAll('.ilist .irow').length > 3"));
  await page.key('j');
};
const newRow = '<article class="vrow irow" data-key="C9/" data-channel="C9" data-thread="" data-message="9.0" data-waits data-ask="9.0"><div class="where"><span class="conv"><span class="cn">dock-crew</span></span><span class="why" data-reason="mention">Mentioned you</span><span class="when">10:02 AM</span></div><div class="body"><span class="by">Owen Pike</span> <p>Are the racks in?</p></div></article>';
await walk('with the Inbox open, typing in the reply box, slk draws the Inbox with a new row', { before: openInbox, change: async () => { state.override.inbox = read('inbox', 'inbox.html').replace('<article class="vrow irow"', newRow + '<article class="vrow irow"'); return ['inbox']; } });
await walk('with the Inbox open, typing in the reply box, slk shows another conversation and the Inbox goes', { before: openInbox, change: async () => { state.conv = 'C2'; return ['channel-head', 'channel', 'channel-box']; } });
await walk('with the Inbox open, typing in the reply box, slk shows another thread', { before: openInbox, change: async () => { state.thread = '2.0'; return ['head', 'thread', 'box']; } });

// The pinned threads' sidebar (pinned.js) shown beside the reply box:
// slk draws it again with a move's notice, which rings a row.
await walk('with the pinned sidebar showing, typing in the reply box, slk draws it with a move\'s notice', {
  from: { override: { pinned: read('pinned', 'day.html') } },
  before: async () => {
    await page.asReader("(slk.pinned.view('slack'), true)");
    // The slk look draws no sidebar: there the walk is the box's alone.
    if ((await js('document.documentElement.dataset.look')) === 't3') await until(() => js("!!document.querySelector('#pinned .pn-row')?.getClientRects().length"));
  },
  change: async () => { state.override.pinned = read('pinned', 'notice-row.html'); return ['pinned']; },
});

// Every part slk can swap, as the server lists them: slk drawing it (what
// it draws there in these checks, or something it could draw), and
// emptying it.
for (const p of serverParts) {
  const now = drawn[p]?.() ?? '';
  const other = slkDraws[p]?.() ?? '';
  if (other && other !== now) await walk(`typing in the reply box, slk draws the ${p} part`, { change: async () => { state.override[p] = other; return [p]; } });
  await walk(`typing in the reply box, slk swaps the ${p} part${now ? ' for nothing' : ''}`, { change: async () => { state.override[p] = ''; return [p]; } });
}

// While the keys are held the key line shows only the hold: "Keys held"
// by its shape, what slk did in the strong ink, and Esc Go on, the label
// and Esc whole inside the window; after Esc, the hints of where the
// cursor is.
const heldAt = Object.fromEntries(Object.entries(heldLines).filter(([n]) => /^at \d+, .*slk shows another thread$/.test(n)).map(([n, l]) => [n.match(/^at (\d+)/)[1], l.during.items[1] && `${l.during.items[1].text}${l.during.items[1].cut ? ' (cut)' : ''}`]));
check(`while the keys are held, the banner shows whole over the whole width of the column of the part it names with Keys held and its shape, the key line shows Esc Go on whole (${Object.keys(heldLines).length} holds), and after Esc the hints again`,
  Object.keys(heldLines).length > 10 && !heldShown.length && Object.keys(heldAt).length === 3, { heldShown, heldAt });
console.log('the note at each width:', JSON.stringify(heldAt));

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
