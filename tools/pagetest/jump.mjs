// Jump: the page's own quick switcher, its keys and clicks, what it asks
// slk for and what it sends. slk's ranking is held to its finder by the
// Go tests; here the stub answers with rows in a fixed order, drawn as
// internal/gui draws them. Run on lib.mjs's stub and headless Chrome;
// every person and message is invented.
//
//   node tools/pagetest/jump.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import path from 'node:path';
import { lookOf, stub, browser, check, done, sleep, esc, fixture } from './lib.mjs';

// ---------- the stub slk ----------
const state = {
  team: 'T1', channel: 'C1', ts: '1.0', chan: 'kiosk-app', open: true, self: 'U2',
  msgs: [
    ['1.0', 'U1', 'Nadia Brook', '9:41', 'AM', '<p>The new kiosk screens are in the review file. <strong>Can someone check the copy</strong> before Friday?</p>'],
    ['2.0', 'U3', 'Owen Pike', '9:58', 'AM', '<p>I can take the header copy.</p>'],
  ],
  outcomes: [], // [id, state, reason]
  jump: false, // slk fed Jump's list
  gen: 0,
};
const HASH = '<span class="g" aria-hidden="true">#</span>';
const LOCK = '<span class="g" role="img" aria-label="private channel"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="7" width="9" height="6.5" rx="1.5"/><path d="M5.5 7V5.5a2.5 2.5 0 0 1 5 0V7"/></svg></span>';
const DM = '<span class="g" role="img" aria-label="active"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3.5" class="fill"/></svg></span>';
const THREADS = '<span class="g" aria-hidden="true"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z"/></svg></span>';
// rows: [id, group, unread, glyph, name, section, end] in slk's order
// with nothing typed.
const rows = [
  ['threads', 'view', false, THREADS, 'Threads', '', ''],
  ['C2', 'lead', true, HASH, 'launch-checklist', 'Starred', '<span class="pill" aria-label="2 mentions">2</span>'],
  ['C3', 'lead', true, LOCK, 'pricing-review', 'Starred', '<span class="dot" role="img" aria-label="unread"></span>'],
  ['D1', 'lead', true, DM, 'Lauren Okafor', 'Direct messages', '<span class="pill" aria-label="1 mention">1</span>'],
  ['C1', 'rest', false, HASH, 'kiosk-app', 'Starred', ''],
  ['C4', 'rest', false, HASH, 'field-ops', 'Channels', ''],
  ['C5', 'rest', false, HASH, 'station-maps', 'Channels', ''],
  ['C6', 'rest', false, HASH, 'design-crit', 'Channels', ''],
];
// remote: what "Slack" finds for a typed query, a channel the user is not in.
const remote = [['C9', 'other', false, HASH, 'launch-retro', '', '<span class="why">Not joined</span>']];
const underline = (name, q) => {
  const i = name.toLowerCase().indexOf(q.toLowerCase());
  if (!q || i < 0) return esc(name);
  return esc(name.slice(0, i)) + '<u>' + esc(name.slice(i, i + q.length)) + '</u>' + esc(name.slice(i + q.length));
};
const shown = ([id, group, unread, g, name, sec, end], q) => ({ id, group, unread, html: `${g}<span class="nm">${underline(name, q)}</span>${q && sec ? `<span class="sec">${esc(sec)}</span>` : ''}${end}` });
const jumpGets = []; // [q, remote, origin, content type]
// A remote search, which slk sends on to Slack, is a POST under slk's
// write checks; a local one is a GET.
function answerJump(req, res) {
  const u = new URL(req.url, 'http://x');
  const q = u.searchParams.get('q') || '';
  const r = req.method === 'POST';
  jumpGets.push([q, r, req.headers.origin, req.headers['content-type']]);
  if (!state.jump) {
    res.statusCode = 404;
    return res.end();
  }
  let out = rows.filter((x) => x[4].toLowerCase().includes(q.toLowerCase()));
  if (q) out = out.filter((x) => x[0] !== 'threads' || 'threads'.includes(q.toLowerCase()));
  if (r) out = out.concat(remote.filter((x) => x[4].includes(q)));
  res.setHeader('Content-Type', 'application/json');
  const body = JSON.stringify({ team: state.team, rows: out.map((x) => shown(x, q)) });
  // slow names a query slk answers late, after the next one.
  if (slow && q === slow) setTimeout(() => res.end(body), 600);
  else res.end(body);
}
let slow = '';

function msgHTML([ts, uid, who, t, ap, body], cont) {
  const cls = ['msg', cont && 'cont', uid === state.self && 'own'].filter(Boolean).join(' ');
  return `<article class="${cls}" id="m-${esc(ts)}"><time class="time" title="Today at ${t} ${ap}">${t}<span class="ampm">${ap}</span></time><div class="main"><div class="who"><span class="name">${esc(who)}</span></div><div class="body">${body}</div></div></article>`;
}
const parts = {
  head: () => `<div class="head-in" data-title="Thread in #${esc(state.chan)}"><span class="where">#${esc(state.chan)}</span><span class="chan">Thread from ${esc(state.msgs[0][2])}</span><span class="count">1 reply</span></div>`,
  // The conversation the thread is in: Search, which Ctrl+F in Jump
  // opens, shows in its column.
  'channel-head': () => `<div class="head-in" data-title="#${esc(state.chan)}"><span class="chan"><span class="hash">#</span>${esc(state.chan)}</span></div>`,
  channel: () => `<div class="msgs" data-team="${state.team}" data-thread="${esc(state.channel)}/"><div class="day" id="cd-1.0">Today</div><article class="msg" id="c-1.0"><time class="time">9:41<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Nadia Brook</span></div><div class="body">${state.msgs[0][5]}</div></div></article></div>`,
  'channel-box': () => `<div data-team="${state.team}" data-thread="${esc(state.channel)}/" data-draft="" data-blocked="" data-placeholder="Message #${esc(state.chan)}"></div>`,
  thread: () => `<div class="msgs" data-team="${state.team}" data-thread="${esc(state.channel + '/' + state.ts)}"><div class="day" id="d-1.0">Today</div>` + state.msgs.map((m) => msgHTML(m, false)).join('') + '</div>',
  box: () => `<div data-team="${state.team}" data-thread="${esc(state.channel + '/' + state.ts)}" data-draft="" data-blocked="" data-also="Also send to #${esc(state.chan)}"></div>`,
  list: () => fs.readFileSync(path.join(fixture('list'), 'list-c1.html'), 'utf8'),
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>',
  jump: () => (state.jump ? `<i data-team="${state.team}" data-gen="${state.gen}" data-wait="300"></i>` : ''),
};

const posts = [];
let answer = { status: 202, body: '' };
const slk = await stub({
  answersMovers: true, // the check answers each jump in its outcomes, as slk would
  part: (n) => parts[n]?.(),
  action: (body, res, req) => {
    posts.push({ origin: req.headers.origin, type: req.headers['content-type'], body });
    if (body.type === 'jump-list' && answer.status === 202) {
      state.jump = true;
      state.gen++;
      setTimeout(() => slk.push('jump'), 20);
    }
    res.statusCode = answer.status;
    res.end(answer.body);
  },
  other: (name, req, res) => {
    if (name.startsWith('jump?')) {
      answerJump(req, res);
      return true;
    }
    return false;
  },
  parts: ['head', 'thread', 'box', 'channel-head', 'channel', 'channel-box', 'list', 'outcomes', 'jump'],
});

// ---------- headless Chrome ----------
const tab = await browser({ width: 760, height: 900 });
const { js, type, mouse, shot, size, consoleLines } = tab;
const key = tab.key;
const settle = () => sleep(250);
const keyline = () => js(`[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))`);
const J = () => js(`(() => {
  const s = document.querySelector('.jump-shade');
  const at = s.querySelector('.jump-row.at');
  return {
    open: !s.hidden,
    focused: document.activeElement === s.querySelector('input'),
    value: s.querySelector('input').value,
    rows: [...s.querySelectorAll('.jump-row')].map((b) => b.dataset.id),
    labs: [...s.querySelectorAll('.lab')].map((e) => e.textContent),
    rules: s.querySelectorAll('.rule').length,
    at: at?.dataset.id,
    under: [...s.querySelectorAll('.jump-row u')].map((u) => u.textContent),
    secs: [...s.querySelectorAll('.jump-row .sec')].map((e) => e.textContent),
    none: s.querySelector('.none')?.textContent || '',
    note: s.querySelector('.jump-note').textContent,
    panelW: s.querySelector('.jump-panel').offsetWidth,
    panelTop: Math.round(s.querySelector('.jump-panel').getBoundingClientRect().top),
    rowH: s.querySelector('.jump-row')?.offsetHeight,
  };
})()`);
const sent = (type) => posts.filter((p) => p.body.type === type);

await tab.open(slk.url);

// ---------- "Jump to…" at the top of the list ----------
const jt = await js(`(() => { const b = document.querySelector('#list .jump-to'); return b && { prev: b.previousElementSibling.className, text: b.textContent, h: b.offsetHeight }; })()`);
check('"Jump to…" sits under the workspace name in the list, with its key Ctrl+P', jt?.prev === 'ws' && jt.text === 'Jump to…Ctrl+P', jt);
slk.push('list');
await settle();
check('... and is back after the list is swapped', (await js(`document.querySelectorAll('#list .jump-to').length === 1 && document.querySelector('#list .jump-to').previousElementSibling.className === 'ws'`)), null);
check('nothing asks slk for the list before Jump opens', posts.length === 0 && jumpGets.length === 0, { posts, jumpGets });

// ---------- Ctrl+T opens it ----------
await key('t', { ctrl: true });
await settle();
let j = await J();
check('Ctrl+T opens Jump with the cursor in its field', j.open && j.focused && j.value === '', j);
let p = sent('jump-list')[0];
check('opening asks slk for its finder\'s list once, naming the workspace, as JSON from the page', sent('jump-list').length === 1 && p.body.team === 'T1' && p.type === 'application/json' && p.origin === new URL(slk.url).origin, posts);
check('with nothing typed: Threads, then "Unread", a rule, "Opened lately", in slk\'s order', JSON.stringify(j.rows) === JSON.stringify(rows.map((r) => r[0])) && JSON.stringify(j.labs) === JSON.stringify(['Unread', 'Opened lately']) && j.rules === 1, j);
check('the first row is the keyboard\'s', j.at === 'threads', j);
// Each look's own panel: its widest, its top, its row.
const panel = { slk: { w: 520, top: 64, row: 38 }, t3: { w: 600, top: 84, row: 36 } }[(await lookOf(tab)).look];
check(`the panel is ${panel.w}px wide at most, ${panel.top}px from the top; rows are ${panel.row}px`, j.panelW <= panel.w && j.panelTop === panel.top && j.rowH === panel.row, j);
check('the key line names Jump\'s keys', JSON.stringify(await keyline()) === JSON.stringify(['↑↓ Move', '↵ Open', 'Esc Close']), await keyline());
await shot('760-switcher.png');

// ---------- moving ----------
await key('ArrowDown');
await key('n', { ctrl: true });
check('↓ and Ctrl+N move down', (await J()).at === 'C3', await J());
await key('p', { ctrl: true });
check('Ctrl+P moves up', (await J()).at === 'C2', await J());
await key('ArrowUp');
await key('ArrowUp');
check('↑ stops at the first row', (await J()).at === 'threads', await J());

// ---------- typing ----------
const before = jumpGets.length;
await type('l');
await type('a');
await sleep(200);
j = await J();
check('typing searches slk for what is typed, one flat list with the letters underlined and the section at the right', JSON.stringify(j.rows) === JSON.stringify(['C2', 'D1']) && j.labs.length === 0 && j.rules === 0 && JSON.stringify(j.under) === JSON.stringify(['la', 'La']) && JSON.stringify(j.secs) === JSON.stringify(['Starred', 'Direct messages']), j);
check('... local searches only while typing', jumpGets.slice(before).every(([, r]) => !r), jumpGets.slice(before));
await sleep(450);
j = await J();
const remoteAsks = jumpGets.slice(before).filter(([, r]) => r);
check('once typing pauses as long as slk waits, slk asks Slack once, for the whole query', remoteAsks.length === 1 && remoteAsks[0][0] === 'la', jumpGets.slice(before));
check('... as a JSON POST from the page, which slk checks as a write', remoteAsks.length === 1 && remoteAsks[0][2] === new URL(slk.url).origin && remoteAsks[0][3] === 'application/json', remoteAsks);
check('... and the channel Slack found shows, marked Not joined', JSON.stringify(j.rows) === JSON.stringify(['C2', 'D1', 'C9']) && (await js(`document.querySelector('.jump-row[data-id="C9"] .why').textContent`)) === 'Not joined', j);
await shot('760-switcher-typed.png');
check('typing sent slk nothing', sent('jump').length === 0 && posts.length === 1, posts);

// ---------- Enter ----------
await key('ArrowDown');
await key('Enter');
await settle();
p = sent('jump').at(-1);
check('Enter posts jump naming the workspace and the keyboard\'s row', p?.body.team === 'T1' && p.body.channel === 'D1' && p.body.thread === '' && p.body.message === '', p);
check('... and Jump stays open until slk answers', (await J()).open, await J());
state.outcomes.push([p.body.id, 'done', '']);
slk.push('outcomes');
await settle();
j = await J();
check('slk opened it: Jump closes and gives the keys back', !j.open && !j.focused && JSON.stringify(await keyline()) !== JSON.stringify(['↑↓ Move', '↵ Open', 'Esc Close']), { j, k: await keyline() });

// ---------- a refusal ----------
await key('p', { ctrl: true });
await settle();
j = await J();
check('Ctrl+P opens Jump too, empty, and asks slk for the list again', j.open && j.value === '' && sent('jump-list').length === 2, { j, n: sent('jump-list').length });
await type('field');
await settle();
await key('Enter');
await settle();
p = sent('jump').at(-1);
check('Enter on the one match posts it', p?.body.channel === 'C4', p);
const busy = 'slk is writing a message in the terminal. Send it or press Esc there first.';
state.outcomes.push([p.body.id, 'refused', busy]);
slk.push('outcomes');
await settle();
j = await J();
check('a refusal says why under the rows, and Jump stays open', j.open && j.note === busy, j);
answer = { status: 503, body: 'slk is busy. Try again in a moment.' };
await key('Enter');
await settle();
check('a refused POST says why', (await J()).note === 'slk is busy. Try again in a moment.', await J());
answer = { status: 202, body: '' };
await shot('760-switcher-refused.png');

// ---------- a join ----------
await js(`(() => { const i = document.querySelector('.jump-shade input'); i.value = ''; i.dispatchEvent(new Event('input')); })()`);
await type('retro');
await sleep(500);
await key('Enter');
await settle();
p = sent('jump').at(-1);
check('a channel the user is not in is posted like any other, and Jump says it is joining', p?.body.channel === 'C9' && (await J()).note === 'Joining…', { p, j: await J() });
state.outcomes.push([p.body.id, 'failed', 'Slack did not let you join it (restricted_action).']);
slk.push('outcomes');
await settle();
check('a failed join says why', (await J()).note === 'Slack did not let you join it (restricted_action).', await J());

// ---------- nothing matches ----------
// Jump opened anew: the failed join's reason goes with the Jump it was said in.
await key('Escape');
await settle();
await key('p', { ctrl: true });
await settle();
await type('zz');
await settle();
check('nothing matching says so and points at search', (await J()).none === 'Nothing matches. Check the spelling, or search messages with Ctrl+F.', await J());
check('with nothing matching the key line names Ctrl+F Search messages and Close, not Move and Open', JSON.stringify(await keyline()) === JSON.stringify(['Ctrl+F Search messages', 'Esc Close']), await keyline());
await shot('760-switcher-none.png');
// The key that line names works where it shows: Ctrl+F closes Jump and
// opens Search with what was typed in its field.
await key('f', { ctrl: true });
await settle();
const carried = await js(`(() => { const i = document.querySelector('#col-chan .search-head input'); return { search: !!i && i.getClientRects().length > 0, value: i?.value ?? null, focused: !!i && document.activeElement === i }; })()`);
check('Ctrl+F in Jump closes it and opens Search with what was typed in its field, the cursor in it', !(await J()).open && carried.search && carried.value === 'zz' && carried.focused, { jump: (await J()).open, carried });
check("... and the key line is Search's: Enter searches for it", (await keyline()).includes('↵ Search'), await keyline());
await shot('760-switcher-to-search.png');
await key('Escape'); // Search closes (before: Jump, which Ctrl+F had left open)
await settle();
await key('p', { ctrl: true });
await settle();
check('... and with rows to move to again the key line names Move and Open', JSON.stringify(await keyline()) === JSON.stringify(['↑↓ Move', '↵ Open', 'Esc Close']), await keyline());

// ---------- Esc, clicks ----------
await key('Escape');
await settle();
check('Esc closes it', !(await J()).open, await J());
const n = posts.length;
// P1.5: in the t3 look's Slack view the sidebar holds Jump, and Slack's
// list does not repeat it (spec 2.6).
await tab.click((await js("!!document.querySelector('#list .jump-to')?.getClientRects().length")) ? '#list .jump-to' : '#pinned .pn-nav.jump');
await settle();
check('a click on "Jump to…" opens it', (await J()).open && (await J()).focused && posts.length === n + 1, await J());
await mouse(400, 600, false);
await sleep(50);
await tab.click('.jump-row[data-id="C5"]');
await settle();
p = sent('jump').at(-1);
check('a click on a row posts it', p?.body.channel === 'C5', p);
state.outcomes.push([p.body.id, 'done', '']);
slk.push('outcomes');
await settle();
check('... and Jump closes once slk opened it', !(await J()).open, await J());
await key('t', { ctrl: true });
await settle();
await mouse(20, 880, true);
await settle();
check('a press beside the panel closes it', !(await J()).open, await J());

// ---------- the list's key line and All keys ----------
// P1.5: under 900 px the t3 look's Slack view shows Slack's list while
// the keyboard is in it (spec 8): h brings it in to click, past the
// conversation's column.
for (let i = 0; i < 2 && !(await js("document.getElementById('list').getClientRects().length > 0")); i++) await key('h');
await tab.click('#list .lrow[data-id="C2"]');
await settle();
// The stub has not answered the row's open-conversation: his keys wait
// for it, and the key line names the wait (page.js, the moving line).
// Then slk answers, the wait is over and the line is the list's again.
check('a click on a list row names its wait in the key line while slk has not answered the open', JSON.stringify((await keyline()).slice(0, 2)) === JSON.stringify(['Opening…', 'Esc Stop waiting']), await keyline());
p = sent('open-conversation').at(-1);
state.outcomes.push([p.body.id, 'done', '']);
slk.push('outcomes');
// At 760 the line ends with "Ctrl+K Actions" and "? All keys" and has
// no room for all of the list's hints: Jump is named where the line
// has room for it (1270).
await size(1270, 900);
await settle();
const kl = await keyline();
check('in the list the key line names Jump after the list\'s own keys, by Ctrl+P, where it has room (1270)', kl.includes('Ctrl+P Jump') && kl.indexOf('Ctrl+P Jump') > kl.indexOf('↵ Open') && !kl.some((h) => h.includes('Ctrl+T')), kl);
await size(760, 900);
await settle();
await key('Escape');
await tab.asReader(`document.activeElement.blur()`);
// Jump's field takes the cursor, not the keyboard out of the list: Jump
// opened from the list closes back onto it, as the reader chose.
await key('p', { ctrl: true });
await settle();
await key('Escape');
await settle();
check('Jump opened from the list and closed with Esc leaves the keyboard in the list', !(await J()).open && (await js('slk.list.active()')), await keyline());
// His Enter there goes to a conversation, and the keyboard with him.
await key('p', { ctrl: true });
await settle();
await type('field');
await settle();
await key('Enter');
await settle();
p = sent('jump').at(-1);
check('... and Enter on a row there takes the keyboard out of the list, to the conversation he jumps to', p?.body.channel === 'C4' && !(await js('slk.list.active()')), { p, line: await keyline() });
state.outcomes.push([p?.body.id, 'done', '']);
slk.push('outcomes');
await settle();
// P1.5: there the list has the window's one column: l brings the thread
// back in to click.
if (!(await js("document.querySelector('#m-1\\\\.0 .body p').getClientRects().length > 0"))) await key('l');
await tab.click('#m-1\\.0 .body p');
await key('?');
await settle();
const all = await js(`[...document.querySelectorAll('.allkeys section')].find((s) => s.querySelector('h3').textContent === 'Move')?.textContent || ''`);
check('All keys lists Ctrl+P for Jump under Move, and not Ctrl+T, which terminal-browser keeps', all.includes('Ctrl+P Jump to a conversation') && !all.includes('Ctrl+T'), all);
await key('?');

// ---------- the mouse and the keyboard's row ----------
// Chrome sends mouseover at a pointer at rest when rows redraw or open
// under it: the keyboard's row follows the mouse only when it moves.
const atRow = () => js(`Number(document.querySelector('.jump-row.at')?.dataset.i ?? -1)`);
const rowXY = (i) => js(`(() => { const r = document.querySelector('.jump-row[data-i="${i}"]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
await key('t', { ctrl: true });
await sleep(500);
const r3 = await rowXY(3);
await mouse(r3[0], r3[1], false);
await settle();
check('the mouse moved onto a row takes the keyboard\'s row there', (await atRow()) === 3, await atRow());
for (let i = 0; i < 3; i++) await key('ArrowUp');
await type('a');
await sleep(500);
check('rows redrawn under a resting mouse leave the keyboard on the first match', (await atRow()) === 0, await atRow());
await key('Escape');
await settle();
await mouse(r3[0], r3[1], false); // at rest where the rows will open
await sleep(200);
await key('t', { ctrl: true });
await settle();
await type('a');
await sleep(500);
const first = await js(`document.querySelector('.jump-row[data-i="0"]')?.dataset.id`);
let m = posts.length;
await key('Enter');
await settle();
p = posts.slice(m).find((x) => x.body.type === 'jump');
check('with the pointer at rest where the panel opens, Enter opens the first match', p?.body.channel === first, { first, p });
state.outcomes.push([p?.body.id, 'done', '']);
slk.push('outcomes');
await settle();
if ((await J()).open) await key('Escape');

// ---------- a late answer ----------
// slk answers "l" after "la": the rows stay those of "la".
slow = 'l';
await key('t', { ctrl: true });
await settle();
await type('l');
await sleep(50);
await type('a');
await sleep(1000);
slow = '';
j = await J();
check('an older query\'s answer arriving late leaves the newer query\'s rows', j.value === 'la' && j.rows.length > 0 && j.under.every((u) => u.toLowerCase() === 'la'), j);
await key('Escape');

// ---------- 1440 ----------
await size(1440, 900);
await key('t', { ctrl: true });
await settle();
await type('la');
await sleep(500);
j = await J();
check(`1440: the panel stays ${panel.w}px wide, ${panel.top}px from the top`, j.panelW === panel.w && j.panelTop === panel.top, j);
await shot('1440-switcher-typed.png');
await key('Escape');

// ---------- his switch by Ctrl+P, then keys at once ----------
// Ctrl+P, a name, Enter: slk leaves the jump pending. What he types and
// presses before slk answers does nothing; once slk answers, Jump
// closes.
await key('p', { ctrl: true });
await settle();
await type('field');
await settle();
const n0 = posts.length;
await key('Enter');
await sleep(150);
p = sent('jump').at(-1);
for (const c of 'ok') await key(c); // keys as his hands press them
await key('Enter');
await sleep(200);
const meanwhile = { posts: posts.slice(n0).map((x) => x.body.type), value: (await J()).value, line: await keyline() };
state.outcomes.push([p.body.id, 'done', '']);
slk.push('outcomes');
await settle();
const after = { open: (await J()).open, waiting: await js('slk.chosen()?.waiting || ""') };
check('Ctrl+P, a name, Enter, then "ok" and Enter before slk answers: only the jump is sent, and once slk answers Jump closes',
  JSON.stringify(meanwhile.posts) === '["jump"]' && meanwhile.value === 'field' && !after.open && !after.waiting, { meanwhile, after });

// ---------- Slack's answer comes while the press waits ----------
// Enter inside the 300 ms the page waits before it asks Slack: Slack's
// answer draws the rows again, and the row he pressed carries the sign on.
await key('p', { ctrl: true });
await settle();
await type('desi');
await js("window.pressedRow = document.querySelector('.jump-row'), 0");
await key('Enter');
const signOn = () => js("(() => { const b = document.querySelector('.jump-row'); return { row: b?.dataset.id, busy: b?.getAttribute('aria-busy'), arc: !!b?.querySelector('svg.taken-arc'), again: b !== window.pressedRow }; })()");
const atPress = await signOn();
await sleep(600);
const atAnswer = await signOn();
check("Slack's answer draws the rows again while his Enter waits: the row he pressed keeps its sign", !atPress.again && atPress.busy === 'true' && atAnswer.again && atAnswer.row === atPress.row && atAnswer.busy === 'true' && atAnswer.arc, { atPress, atAnswer });
state.outcomes.push([sent('jump').at(-1).body.id, 'done', '']);
slk.push('outcomes');
await settle();
check('... and once slk opened it, Jump closes and the sign goes', !(await J()).open && (await signOn()).busy === null, { ...(await signOn()), open: (await J()).open });

const errs = tab.scriptErrors();
check('the page threw nothing', errs.length === 0, errs);
done();
// page-test: areas=thread
