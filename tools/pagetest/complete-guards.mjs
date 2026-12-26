// What keeps a completion list from acting on the wrong text: the caret
// leaving what is typed, a late answer, the cursor leaving the box, an
// input method, a reconnect, a name with markup, and where the list
// opens over an edit box near the top. The stub is complete.mjs's: it
// hands a box's lists over on complete-list and ranks with a plain
// prefix match. Every person and message is invented.
//
//   node tools/pagetest/complete-guards.mjs   (tools/page-test.sh runs every check)
import { stub, browser, check, done, sleep, esc } from './lib.mjs';

// ---------- the stub slk ----------
const state = {
  team: 'T1', channel: 'C1', ts: '1.0', chan: 'design-review', self: 'U2', edit: ['', '', ''],
  msgs: [
    ['1.0', 'U1', 'Nadia Brook', '9:41', 'AM', '<p>The receipts screen still shows last week\'s totals. Can someone look?</p>'],
    ['3.0', 'U2', 'Rafa Linde', '10:12', 'AM', '<p>I can look after the standup.</p>'],
  ],
  chanMsgs: [['20.0', 'U4', 'Ines Kato', '9:02', 'AM', '<p>Morning. The new map tiles are in.</p>']],
  outcomes: [],
};
// What slk's lists hold: [name, detail, glyph] for people and groups,
// [name, glyph] for channels, [name, html] for emoji.
const people = [['Owen Pike', 'owen', ''], ['Olga Varga', 'olga.v', ''], ['ops-team', 'Group', '@'], ['Omar Daly', 'omar · not in this channel', ''], ['Nadia Brook', 'nadia', ''], ['here', 'Everyone in the channel who is active', '@'], ['Marit Solberg', 'marit', ''], ['Mei-Lin Castell', 'meilin', ''], ['maps-team', 'Group', '@'], ['<b>Ana</b> Reyes', 'ana', '']];
const channels = [['kiosk-app', '#'], ['kiosk-ops', 'private'], ['field-ops', '#']];
const emoji = [['tada', '🎉'], ['taco', '🌮'], ['taxi', '🚕'], ['thumbsup', '👍']];
let handed = { thread: 0, channel: 0 };
let slow = '';

function rank(list, q) {
  const f = (n) => n.toLowerCase().startsWith(q.toLowerCase());
  if (list === 'mention') return people.filter(([n]) => f(n)).slice(0, 7).map(([n, d, g]) => ({ name: n, detail: d, glyph: g, insert: `@${n} ` }));
  if (list === 'channel') return channels.filter(([n]) => f(n)).slice(0, 5).map(([n, g]) => ({ name: n, detail: '', glyph: g, insert: `#${n} ` }));
  return emoji.filter(([n]) => f(n)).slice(0, 5).map(([n, h]) => ({ name: `:${n}:`, detail: '', glyph: '', html: h, insert: `:${n}: ` }));
}

function msgHTML([ts, uid, who, t, ap, body], prefix) {
  const cls = ['msg', uid === state.self && 'own'].filter(Boolean).join(' ');
  return `<article class="${cls}" id="${prefix}${esc(ts)}"><time class="time" title="Today at ${t} ${ap}">${t}<span class="ampm">${ap}</span></time><div class="main"><div class="who"><span class="name">${esc(who)}</span></div><div class="body">${body}</div></div></article>`;
}
const parts = {
  head: () => `<div class="head-in" data-title="Thread in #${esc(state.chan)}"><span class="where">#${esc(state.chan)}</span><span class="chan">Thread from ${esc(state.msgs[0][2])}</span><span class="count">1 reply</span></div>`,
  thread: () => `<div class="msgs" data-team="${state.team}" data-thread="${state.channel}/${state.ts}"><div class="day" id="d-1.0">Today</div>` + state.msgs.map((m) => msgHTML(m, 'm-')).join('') + '</div>',
  box: () => `<div data-team="${state.team}" data-thread="${state.channel}/${state.ts}" data-draft="" data-hold="" data-acks="" data-blocked="" data-also="Also send to #${esc(state.chan)}"></div>`,
  'channel-head': () => `<div class="head-in" data-title="#${esc(state.chan)}"><span class="chan"><span class="hash">#</span>${esc(state.chan)}</span></div>`,
  channel: () => `<div class="msgs" data-team="${state.team}" data-thread="${state.channel}/"><div class="day" id="cd-20.0">Today</div>` + state.chanMsgs.map((m) => msgHTML(m, 'c-')).join('') + '</div>',
  'channel-box': () => `<div data-team="${state.team}" data-thread="${state.channel}/" data-draft="" data-hold="" data-acks="" data-blocked="" data-placeholder="Message #${esc(state.chan)}"></div>`,
  edit: () => `<div data-id="${esc(state.edit[0])}" data-message="${esc(state.edit[1])}">${esc(state.edit[2])}</div>`,
  complete: () => (handed.last ? `<i data-box="${handed.last}" data-gen="${handed.thread + handed.channel}"></i>` : ''),
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>',
};
const searches = [];
const slk = await stub({
  answersMovers: true, // each begin-edit and save, with the edit it changes
  part: (n) => parts[n]?.(),
  parts: ['head', 'thread', 'box', 'channel-head', 'channel', 'channel-box', 'edit', 'outcomes'],
  action: (b, res) => {
    res.statusCode = 202;
    res.end();
    if (b.type === 'complete-list') {
      const box = b.thread ? 'thread' : 'channel';
      handed[box]++;
      handed.last = box;
      slk.push('complete');
    }
  },
  other: (name, req, res) => {
    if (!name.startsWith('complete?')) return false;
    const u = new URL(name, 'http://x/');
    const box = u.searchParams.get('box');
    searches.push({ box, list: u.searchParams.get('list'), q: u.searchParams.get('q') });
    if (!handed[box]) {
      res.statusCode = 404;
      res.end();
      return true;
    }
    res.setHeader('Content-Type', 'application/json');
    const body = JSON.stringify(rank(u.searchParams.get('list'), u.searchParams.get('q')));
    // slow names a query slk answers late, after the next one.
    if (slow && u.searchParams.get('q') === slow) setTimeout(() => res.end(body), 600);
    else res.end(body);
    return true;
  },
});
const posts = slk.posts;
// sent is what the page posted but the box's writes, its asks for a list
// and its asks of how a text will read (draft-preview, a read).
const sent = () => posts.filter((p) => p.type !== 'draft' && p.type !== 'complete-list' && p.type !== 'draft-preview');

// ---------- headless Chrome over the DevTools protocol ----------
const tab = await browser({ width: 1440, height: 900 });
const { js, type, shot, size } = tab;
const key = tab.key;
const keyline = () => js(`[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))`);
const list = () => js(`(() => { const p = document.querySelector('.complete'); return { open: !p.hidden, lab: p.querySelector('.lab').textContent, rows: [...p.querySelectorAll('.row')].map((r) => [...r.children].map((c) => c.textContent.trim()).filter(Boolean).join(' ')), at: [...p.querySelectorAll('.row')].findIndex((r) => r.classList.contains('at')), none: p.querySelector('.none')?.textContent || '' }; })()`);
const boxState = (sel = '#box') => js(`(() => { const a = document.querySelector('${sel}'); return { value: a.value, caret: a.selectionStart, focused: document.activeElement === a }; })()`);
const settle = () => sleep(250);
// typeKeys types s a key at a time, as a person does: a list opens on a
// trigger typed, not on one pasted.
const typeKeys = async (s) => {
  for (const ch of s) await type(ch);
};

await size(1440, 900);
await tab.open(slk.url);
await tab.seen();

// setBox puts v in the reply box with the caret at caret, as the reader
// would.
const setBox = (v, caret) => tab.asReader(`(() => { const a = document.getElementById('box'); a.focus(); a.value = ${JSON.stringify(v)}; a.dispatchEvent(new Event('input', { bubbles: true })); a.setSelectionRange(${caret}, ${caret}); })()`);
// clickAtChar clicks with the real mouse in the box at character i of
// its one line of text.
async function clickAtChar(i) {
  const xy = await js(`(() => { const a = document.getElementById('box'); const r = a.getBoundingClientRect(); const cs = getComputedStyle(a); const c = document.createElement('canvas').getContext('2d'); c.font = cs.font; const x = r.left + parseFloat(cs.paddingLeft) + c.measureText(a.value.slice(0, ${i})).width; return [x, r.top + parseFloat(cs.paddingTop) + 8]; })()`);
  await tab.mouse(xy[0], xy[1], true);
}
const keyIn = (k, extra = '') => js(`document.getElementById('box').dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true, cancelable: true${extra} }))`);

// ---------- the caret leaves what is typed ----------
await tab.click('#box');
await setBox(' is on it', 0);
await typeKeys('@ow');
await settle();
let l = await list();
check('@ow before text opens the list with Owen', l.open && l.rows[0] === 'Owen Pike owen', l);
await clickAtChar(12);
await settle();
l = await list();
let b = await boxState();
check('a click at the end of the text closes the list and changes nothing', !l.open && b.value === '@ow is on it', { l, b });
await key('Escape');

// A pick with the caret moved and the list not yet closed puts nothing in.
await setBox(' is on it', 0);
await typeKeys('@ow');
await settle();
const nb = sent().length;
// In one task, before the caret's selectionchange closes the list.
await js(`(() => { const a = document.getElementById('box'); a.setSelectionRange(8, 8); a.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); })()`);
await settle();
b = await boxState();
check('Enter with the caret away from the name puts nothing in and sends nothing', b.value === '@ow is on it' && !(await list()).open && sent().length === nb, { b, sent: sent().slice(nb) });

// The caret put before the @ with the mouse, then Enter.
await setBox('thanks ', 7);
await typeKeys('@ow');
await settle();
await clickAtChar(2);
await settle();
// The reader's own Enter: the reply it sends is his.
await tab.key('Enter');
await settle();
check('a caret put before the @ closes the list, and Enter throws nothing', !(await list()).open && tab.scriptErrors().length === 0, tab.scriptErrors());
// With the list closed, that Enter sent the reply, as slk's does: slk
// takes it, so the box is free for what follows.
for (const p of sent().slice(nb)) state.outcomes.push([p.id, 'done']);
slk.push('outcomes');
await settle();

// ---------- a late answer ----------
// slk answers "o" after "ow": the rows stay those of "ow".
await setBox('', 0);
await typeKeys('@');
await settle();
slow = 'o';
await typeKeys('o');
await sleep(50);
await typeKeys('w');
await sleep(1000);
slow = '';
l = await list();
check('an older letter\'s answer arriving late leaves the newer rows', l.lab.endsWith('“ow”') && l.rows.length === 1 && l.rows[0] === 'Owen Pike owen', l);
await key('Escape');

// ---------- the cursor leaves the box ----------
await setBox('', 0);
await typeKeys('@o');
await settle();
await tab.asReader('document.getElementById("box").blur()');
await settle();
check('the cursor leaving the box closes the list', !(await list()).open, await list());

// ---------- an input method ----------
// A key that belongs to a composition is the input method's, not the
// list's.
await setBox('', 0);
await typeKeys('@o');
await settle();
await keyIn('ArrowDown', ', isComposing: true');
await keyIn('Enter', ', isComposing: true');
await settle();
l = await list();
b = await boxState();
check('during a composition ↓ and Enter leave the list and the box alone', l.open && l.at === 0 && b.value === '@o', { l, b });
await key('Escape');

// ---------- a reconnect ----------
// slk lets what it handed go when the last page leaves: the complete
// part comes back empty, and an open list asks for its lists again.
await setBox('', 0);
await typeKeys('@o');
await settle();
const asked = posts.filter((p) => p.type === 'complete-list').length;
handed.last = '';
slk.push('complete');
await settle();
check('an emptied complete part has an open list ask slk again', posts.filter((p) => p.type === 'complete-list').length === asked + 1, posts.filter((p) => p.type === 'complete-list').length - asked);
handed.last = 'thread';
await key('Escape');

// ---------- a name with markup ----------
await setBox('', 0);
await typeKeys('@<');
await settle();
const row = await js(`(() => { const r = document.querySelector('.complete .row'); return r && { text: r.querySelector('.n').textContent, tags: r.querySelectorAll('.n *').length }; })()`);
check('a name from Slack with markup in it shows as text', row?.text === '<b>Ana</b> Reyes' && row.tags === 0, row);
await key('Escape');

// ---------- an edit box near the top ----------
// With no room above the edit box, the list opens under it.
for (const w of [1440, 760]) {
  await size(w, 900);
  await settle();
  await tab.asReader('document.activeElement?.blur()');
  await tab.click('#m-3\\.0 .body p');
  await key('E');
  await settle();
  const begin = posts.filter((p) => p.type === 'begin-edit').at(-1);
  state.edit = [begin.id, '3.0', 'I can look after the standup.'];
  state.outcomes.push([begin.id, 'done']);
  slk.push('edit', 'outcomes');
  await settle();
  await typeKeys(' @');
  await settle();
  const r = await js(`(() => { const p = document.querySelector('.complete').getBoundingClientRect(); const e = document.querySelector('.editor').getBoundingClientRect(); return { open: !document.querySelector('.complete').hidden, top: Math.round(p.top), editorBottom: Math.round(e.bottom), rows: document.querySelectorAll('.complete .row').length }; })()`);
  check(`${w}: the list over an edit box near the top opens under it, on screen`, r.open && r.rows > 0 && r.top >= r.editorBottom, r);
  await shot(`${w}-complete-under-edit.png`);
  await key('Escape');
  await key('Escape');
  await settle();
}

const errs = tab.scriptErrors();
check('no script errors', errs.length === 0, errs);
done();
// page-test: gate areas=composer
