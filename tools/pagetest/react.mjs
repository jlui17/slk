// Reactions and the emoji picker: a reaction as a button, the picker's
// search and keys, and slk's answer to each toggle, which the stub
// plays. Run on lib.mjs's stub and headless Chrome; every person and
// message is invented.
//
//   node tools/pagetest/react.mjs   (tools/page-test.sh runs every check)
import { lookOf, stub, browser, check, done, sleep, esc } from './lib.mjs';

// ---------- the stub slk ----------
// Every emoji the stub knows: name, glyph (or null for the custom image),
// and the name a reaction goes under.
const EMOJI = [
  ['+1', '👍'], ['thumbsup', '👍', '+1'], ['white_check_mark', '✅'], ['tada', '🎉'], ['eyes', '👀'], ['pray', '🙏'], ['smile', '😄'],
  ['heart', '❤️'], ['rocket', '🚀'], ['fire', '🔥'], ['thinking_face', '🤔'], ['joy', '😂'], ['clap', '👏'], ['100', '💯'],
  ['raised_hands', '🙌'], ['sweat_smile', '😅'], ['wave', '👋'], ['dart', '🎯'], ['taco', '🌮'], ['taxi', '🚕'], ['coffee', '☕'],
  ['bug', '🐛'], ['wrench', '🔧'], ['paperclip', '📎'], ['hourglass', '⌛'], ['rain_cloud', '🌧️'], ['bike', '🚲'], ['map', '🗺️'],
  ['lock', '🔒'], ['bulb', '💡'], ['pushpin', '📌'], ['test_tube', '🧪'], ['partying_face', '🥳'], ['star', '⭐'], ['sunny', '☀️'],
  ['table_tennis_paddle_and_ball', '🏓'], ['tangerine', '🍊'], ['tanabata_tree', '🎋'], ['shipit', null], ['apple', '🍎'], ['banana', '🍌'],
].map(([name, glyph, react]) => ({ name, react: react || name, html: glyph ?? `<img class="emoji" src="img/gui-shipit" alt=":${name}:">` }));
const USED = ['+1', 'white_check_mark', 'tada', 'eyes', 'pray', 'smile', 'heart', 'rocket', 'fire', 'thinking_face', 'joy', 'clap', '100', 'raised_hands', 'sweat_smile', 'wave', 'dart', 'taco', 'taxi', 'coffee', 'bug', 'wrench', 'paperclip', 'hourglass', 'shipit'];
const byName = new Map(EMOJI.map((e) => [e.name, e]));
function search(q) {
  const used = USED.map((n) => byName.get(n)).filter((e) => e.name.startsWith(q));
  const rest = EMOJI.filter((e) => !USED.includes(e.name)).sort((a, b) => (a.name < b.name ? -1 : 1));
  const others = [...rest.filter((e) => e.name.startsWith(q)), ...rest.filter((e) => !e.name.startsWith(q) && e.name.includes(q))];
  return { used: used.length, emoji: [...used, ...others] };
}
const SHIPIT = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#93bbf0"/><path d="M9 20h14l-3 5H12z" fill="#2f2824"/><path d="M15 7h2v12h-2z M17 8l6 6h-6z" fill="#2f2824"/></svg>`);

const state = {
  team: 'T1', channel: 'C1', ts: '1.0', chan: 'design-review', self: 'U2',
  msgs: [
    { ts: '1.0', uid: 'U1', who: 'Nadia Brook', t: '9:41', ap: 'AM', body: '<p>The new onboarding screens are in the review file. <strong>Can someone check the copy</strong> before Friday?</p>', reacts: [['+1', 1, false]] },
    { ts: '2.0', uid: 'U3', who: 'Owen Pike', t: '9:58', ap: 'AM', body: '<p>I can take the header copy. The second screen still says <code>signup_v2</code> in one place.</p>', reacts: [] },
    { ts: '3.0', uid: 'U2', who: 'Rafa Linde', t: '10:12', ap: 'AM', body: '<p>I turned the flag on for the test group and replayed yesterday\'s run. <strong>All 14 sign-ups went through.</strong></p>', reacts: [['tada', 2, false]] },
    { ts: '4.0', uid: 'U4', who: 'Ines Kato', t: '2:30', ap: 'PM', body: '<p>Thank you. Then we can turn it on for everyone on Monday. Any objection?</p>', reacts: [['white_check_mark', 1, true]] },
    { ts: '5.0', uid: 'U3', who: 'Owen Pike', t: '2:41', ap: 'PM', body: '<p>None from me. I\'ll write the rollout note.</p>', reacts: [] },
  ],
  outcomes: [], // [id, state, reason]
  emojiGen: 0, // 0: slk has fed no list
};
const posts = [];
const searches = [];
// How slk answers the next action: 'ok' (Slack takes it), 'fail' (shown,
// then rolled back with Slack's reason), 'refuse' (nothing done).
let mode = 'ok';

function pillHTML([name, count, mine]) {
  const e = byName.get(name);
  return `<button type="button" class="react${mine ? ' mine' : ''}" data-emoji="${esc(name)}" title=":${esc(name)}:" aria-pressed="${mine}"><span class="emoji">${e.html}</span>${count}${mine ? '<span class="you">you</span>' : ''}</button>`;
}
function msgHTML(m, cont) {
  const pending = m.ts.startsWith('local:');
  const cls = ['msg', cont && 'cont', m.uid === state.self && 'own', pending && 'pending', m.ephemeral && 'ephemeral'].filter(Boolean).join(' ');
  const when = pending ? '<span class="time sending">Sending</span>' : `<time class="time" title="Today at ${m.t} ${m.ap}">${m.t}${cont ? '' : `<span class="ampm">${m.ap}</span>`}</time>`;
  const reacts = m.reacts.length ? `<div class="reacts">${m.reacts.map(pillHTML).join('')}</div>` : '';
  return `<article class="${cls}" id="m-${esc(m.ts)}">${when}<div class="main">${cont ? '' : `<div class="who"><span class="name">${esc(m.who)}</span></div>`}<div class="body">${m.body}</div>${reacts}</div></article>`;
}
const parts = {
  head() {
    const n = state.msgs.length - 1;
    return `<div class="head-in" data-title="Thread in #${esc(state.chan)}"><span class="where">#${esc(state.chan)}</span><span class="chan">Thread from ${esc(state.msgs[0].who)}</span><span class="count">${n} replies</span></div>`;
  },
  thread() {
    return `<div class="msgs" data-team="${state.team}" data-thread="${esc(state.channel + '/' + state.ts)}"><div class="day" id="d-1.0">Today</div>` + state.msgs.map((m, i) => msgHTML(m, i > 1 && state.msgs[i - 1].uid === m.uid)).join('') + '</div>';
  },
  box() {
    return `<div data-team="${state.team}" data-thread="${esc(state.channel + '/' + state.ts)}" data-draft="" data-blocked="" data-also="Also send to #${esc(state.chan)}"></div>`;
  },
  outcomes() {
    return '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>';
  },
  emoji() {
    return state.emojiGen ? `<i data-gen="${state.emojiGen}"></i>` : '';
  },
};
// push is one commit of slk's (lib.mjs's stub).
function push(...names) {
  slk.push(...names);
}

// toggleOn is slk's toggle: the reader's reaction goes on or comes off.
function toggleOn(m, name) {
  const r = m.reacts.find((x) => x[0] === name);
  if (r && r[2]) {
    r[1]--;
    r[2] = false;
    if (!r[1]) m.reacts.splice(m.reacts.indexOf(r), 1);
  } else if (r) {
    r[1]++;
    r[2] = true;
  } else m.reacts.push([name, 1, true]);
}
function slkTakes(body) {
  const m = state.msgs.find((x) => x.ts === body.message);
  if (body.type === 'emoji-list') {
    if (mode === 'refuse') { state.outcomes.push([body.id, 'refused', 'slk has switched to another workspace, so nothing was sent.']); push('outcomes'); return; }
    state.emojiGen++;
    state.outcomes.push([body.id, 'done']);
    push('outcomes', 'emoji');
    return;
  }
  if (body.type !== 'react') return;
  if (mode === 'refuse' || !m) { state.outcomes.push([body.id, 'refused', 'That message is no longer in the thread, so nothing was sent.']); push('outcomes'); return; }
  toggleOn(m, body.emoji);
  state.outcomes.push([body.id, 'pending']);
  push('thread', 'outcomes');
  setTimeout(() => {
    const o = state.outcomes.find((x) => x[0] === body.id);
    if (mode === 'fail') { toggleOn(m, body.emoji); o[1] = 'failed'; o[2] = 'Slack did not take the reaction (too_many_reactions).'; push('thread', 'outcomes'); } else { o[1] = 'done'; push('outcomes'); }
  }, 500);
}

const slk = await stub({
  part: (n) => parts[n]?.(),
  parts: ['head', 'thread', 'box', 'outcomes'],
  other: (name, req, res) => {
    const u = new URL(name, 'http://x/');
    if (req.method === 'GET' && u.pathname === '/emoji') {
      searches.push(u.searchParams.get('q'));
      if (!state.emojiGen) { res.statusCode = 404; res.end('404 page not found'); return true; }
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(search(u.searchParams.get('q') || '')));
      return true;
    }
    if (req.method === 'GET' && u.pathname === '/img/gui-shipit') {
      res.setHeader('Content-Type', 'image/svg+xml');
      res.end(SHIPIT);
      return true;
    }
    return false;
  },
  action: (b, res, req) => {
    posts.push({ origin: req.headers.origin, type: req.headers['content-type'], body: b });
    res.statusCode = 202;
    res.end();
    setTimeout(() => slkTakes(b), 20);
  },
});
const pageURL = slk.url;

// ---------- headless Chrome over the DevTools protocol ----------
const tab = await browser({ width: 760, height: 900 });
const { js, type, mouse, shot, size, consoleLines } = tab;
const key = tab.key;
const click = (sel) => tab.click(sel);
async function typeKeys(s) { for (const c of s) await key(c); }
const sel = () => js(`(() => { const s = [...document.querySelectorAll('.msg.sel')]; return { ids: s.map((e) => e.id), act: s.map((e) => e.classList.contains('act')), bar: s.map((e) => [...e.querySelectorAll(':scope > .acts button')].map((b) => b.dataset.action)) }; })()`);
const keyline = () => js(`[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))`);
const pickerState = () => js(`(() => { const p = document.getElementById('emoji-picker'); const at = p.querySelector('button.at');
  const m = p.hidden ? null : document.getElementById('m-' + (document.querySelector('.msg.sel')?.id.slice(2)));
  return { open: !p.hidden, focused: document.activeElement === p.querySelector('input'), q: p.querySelector('input').value,
    labs: [...p.querySelectorAll('.lab')].map((e) => e.textContent), n: p.querySelectorAll('.grid button').length,
    at: at?.title || '', atIndex: at ? Number(at.dataset.i) : -1, picked: p.querySelector('.picked').textContent, none: p.querySelector('.none')?.textContent || '',
    placeholder: p.querySelector('input').placeholder }; })()`);
const pills = (ts) => js(`[...document.querySelectorAll('#m-${ts.replace('.', '\\\\.')} .react')].map((b) => b.dataset.emoji + ':' + b.textContent + (b.classList.contains('mine') ? ':mine' : ''))`);
const noteOf = (ts) => js(`document.querySelector('#m-${ts.replace('.', '\\\\.')} .note')?.textContent || ''`);
async function settle(ms = 300) { await sleep(ms); }
const lastPost = () => posts.at(-1)?.body;

await size(760, 900);
await tab.open(pageURL);
await tab.seen();

// ---------- the bar and the key line ----------
await click('#m-2\\.0 .body p');
await settle();
let s = await sel();
check('someone else\'s message: the bar holds React, then Reply', JSON.stringify(s.bar[0]) === '["react","reply","copy","more"]', s);
check('... and the key line offers r React', (await keyline()).includes('r React'), await keyline());
check('nothing was sent to slk yet: the picker\'s list is not loaded before it opens', posts.length === 0 && searches.length === 0, { posts, searches });

// ---------- a click on a reaction ----------
await click('#m-3\\.0 .react[data-emoji=tada]');
await settle();
let p = lastPost();
check('a click on someone\'s reaction sends react with its emoji and the message', p?.type === 'react' && p.emoji === 'tada' && p.message === '3.0' && p.team === 'T1' && p.channel === 'C1' && p.thread === '1.0' && posts.at(-1).type === 'application/json', p);
check('... and the page shows the reader\'s own reaction, amber with "you"', JSON.stringify(await pills('3.0')) === '["tada:🎉3you:mine"]', await pills('3.0'));
const color = await js(`getComputedStyle(document.querySelector('#m-3\\\\.0 .react.mine .you')).color`);
const lk = await lookOf(tab);
const amber = lk.look === 'slk' ? 'rgb(234, 181, 98)' : { light: 'rgb(138, 61, 6)', dark: 'rgb(252, 211, 77)' }[lk.theme];
check('"you" is amber', color === amber, color);
await shot('760-react-own.png');
await click('#m-3\\.0 .react[data-emoji=tada]');
await settle();
check('a second click takes it off again', JSON.stringify(await pills('3.0')) === '["tada:🎉2"]' && lastPost().emoji === 'tada', await pills('3.0'));
await settle(600); // Slack's answer to the second click lands before the next case
check('a click on a reaction leaves the selection where it was', (await sel()).ids[0] === 'm-2.0', await sel());

mode = 'fail';
await click('#m-4\\.0 .react[data-emoji=white_check_mark]');
await sleep(200);
check('failing: the reaction comes off at once', JSON.stringify(await pills('4.0')) === '[]', await pills('4.0'));
await settle(800);
check('... comes back when Slack refuses', JSON.stringify(await pills('4.0')) === '["white_check_mark:✅1you:mine"]', await pills('4.0'));
check('... and the reason shows under the message', (await noteOf('4.0')) === 'Slack did not take the reaction (too_many_reactions).', await noteOf('4.0'));
await shot('760-react-failed.png');
mode = 'refuse';
await click('#m-1\\.0 .react[data-emoji="+1"]');
await settle();
check('a refusal shows under its message', (await noteOf('1.0')).startsWith('That message is no longer'), await noteOf('1.0'));
mode = 'ok';

// ---------- the picker: r ----------
await click('#m-2\\.0 .body p');
await settle();
const before = posts.length;
await key('r');
await settle(500);
let k = await pickerState();
check('r opens the picker with the cursor in its search field', k.open && k.focused && k.placeholder === 'Search emoji', k);
check('it asks slk for the list once, naming the message', posts.length === before + 1 && lastPost().type === 'emoji-list' && lastPost().message === '2.0', posts.slice(before));
check('with nothing typed: Often used, then the rest', JSON.stringify(k.labs) === '["Often used","Other emoji"]' && k.n === 41, k);
check('the first emoji has the keyboard and is named under the grid', k.at === ':+1:' && k.picked === '👍:+1:', k);
check('the picker key line: Move, React, Close', JSON.stringify(await keyline()) === JSON.stringify(['←→↑↓ Move', '↵ React', 'Esc Close']), await keyline());
const geo = await js(`(() => { const p = document.getElementById('emoji-picker').getBoundingClientRect(); const m = document.getElementById('m-2.0').getBoundingClientRect(); return { top: Math.round(p.top - m.bottom), right: Math.round(m.right - p.right), w: Math.round(p.width) }; })()`);
check('it opens 12px under its message, at the message\'s right edge, 322px wide', geo.top === 12 && geo.right === 0 && geo.w === 322, geo);
await shot('760-picker.png');
await key('ArrowRight');
await key('ArrowRight');
check('→ moves one emoji', (await pickerState()).at === ':tada:', await pickerState());
await key('ArrowDown');
check('↓ moves one row, to the same column', (await pickerState()).atIndex === 10, await pickerState());
await key('ArrowDown');
await key('ArrowDown');
check('↓ onto the short last row of Often used lands on its nearest emoji', (await pickerState()).atIndex === 24, await pickerState());
await key('ArrowDown');
check('↓ again goes on into the rest', (await pickerState()).atIndex === 25, await pickerState());
await key('ArrowUp');
check('↑ goes back up a row', (await pickerState()).atIndex === 24, await pickerState());
await key('ArrowLeft');
check('← moves back one', (await pickerState()).atIndex === 23, await pickerState());
await key('n', { ctrl: true });
await key('n', { ctrl: true });
check('Ctrl+N moves on one, as in slk\'s picker', (await pickerState()).atIndex === 25, await pickerState());
await key('p', { ctrl: true });
check('Ctrl+P moves back one', (await pickerState()).atIndex === 24, await pickerState());
await key('Escape');
await settle();
k = await pickerState();
s = await sel();
check('Esc closes it, sends nothing, and the keyboard is back on the messages', !k.open && !k.focused && posts.length === before + 1 && s.ids[0] === 'm-2.0' && s.act[0], { k, s });

// The keyboard's emoji follows the mouse only when it moves: Chrome
// sends mouseover at a pointer at rest when the grid redraws under it.
await key('r');
await settle(400);
const e5 = await js(`(() => { const r = document.querySelector('#emoji-picker .grid button[data-i="5"]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
await mouse(e5[0], e5[1], false);
await settle();
check('the mouse moved onto an emoji takes the keyboard there', (await pickerState()).atIndex === 5, await pickerState());
for (let i = 0; i < 5; i++) await key('ArrowLeft');
await typeKeys('ta');
await settle();
check('a grid redrawn under a resting mouse leaves the keyboard on the first match', (await pickerState()).atIndex === 0, await pickerState());
await key('Escape');
await settle();
await mouse(5, 5, false);

// typing searches, and Enter reacts with the first match.
await key('r');
await settle(400);
await typeKeys('ta');
await settle();
k = await pickerState();
check('typing searches slk: the label names what was typed', JSON.stringify(k.labs) === '["Emoji matching “ta”"]' && searches.at(-1) === 'ta', { k, q: searches.at(-1) });
check('the first match has the keyboard', k.at === ':tada:' && k.atIndex === 0, k);
await shot('760-picker-search.png');
// The picker outlives a swap of the messages, the cursor in its field.
state.msgs[4].body = '<p>None from me. I\'ll write the rollout note today.</p>';
push('thread', 'head', 'box');
await settle();
k = await pickerState();
check('a swap of the messages leaves the picker, its text and its cursor', k.open && k.focused && k.q === 'ta', k);
await key('Enter');
await settle();
p = lastPost();
check('Enter reacts with the match on the picker\'s message, and closes it', p.type === 'react' && p.emoji === 'tada' && p.message === '2.0' && !(await pickerState()).open, p);
check('... and the reaction shows', JSON.stringify(await pills('2.0')) === '["tada:🎉1you:mine"]', await pills('2.0'));
await key('r');
await settle(400);
await typeKeys('thumb');
await settle();
await key('Enter');
await settle();
check('an alias reacts under the name Slack records', lastPost().emoji === '+1' && lastPost().message === '2.0', lastPost());
await key('r');
await settle(400);
await typeKeys('zzz');
await settle();
check('no match says so', (await pickerState()).none === 'No emoji matches. Keep typing, or press Esc.', await pickerState());
await key('Enter');
check('Enter with no match sends nothing', lastPost().type === 'emoji-list', lastPost());
await key('Escape');

// ---------- the mouse ----------
await js(`document.getElementById('m-5.0').scrollIntoView({ block: 'center' })`);
await settle();
const r5 = await js(`(() => { const r = document.querySelector('#m-5\\\\.0 .body').getBoundingClientRect(); return [r.left + 20, r.top + 5]; })()`);
await mouse(r5[0], r5[1], false);
await settle();
await click('#m-5\\.0 > .acts button[data-action=react]');
await settle(400);
k = await pickerState();
check('React on the hovered message opens the picker under it and selects it', k.open && k.focused && (await sel()).ids[0] === 'm-5.0', { k, s: await sel() });
await js(`document.querySelector('#emoji-picker .found').scrollTop = 1000`);
await settle();
const img = await js(`(() => { const i = document.querySelector('#emoji-picker img.emoji'); return i ? { w: i.naturalWidth, src: i.getAttribute('src'), lazy: i.loading } : null; })()`);
check('a custom emoji shows as its image through slk\'s server', img?.w > 0 && img.src === 'img/gui-shipit' && img.lazy === 'lazy', img);
await js(`document.querySelector('#emoji-picker button[title=":shipit:"]').scrollIntoView({ block: 'nearest' })`);
await click('#emoji-picker button[title=":shipit:"]');
await settle();
check('a click on an emoji reacts with it', lastPost().type === 'react' && lastPost().emoji === 'shipit' && lastPost().message === '5.0' && !(await pickerState()).open, lastPost());
check('... and the custom emoji shows on the message as an image', (await pills('5.0'))[0]?.startsWith('shipit:1you:mine'), await pills('5.0'));
await key('r');
await settle(400);
await click('#m-1\\.0 .body p');
await settle();
check('a press elsewhere closes the picker', !(await pickerState()).open, await pickerState());

// The picker closes when its message leaves the thread.
await click('#m-5\\.0 .body p');
await key('r');
await settle(400);
const gone = state.msgs.pop();
push('thread', 'head');
await settle();
check('its message leaving the thread closes the picker', !(await pickerState()).open, await pickerState());
// slk took the picker away from under his keys: the page says nothing
// of it, and his keys are the thread's.
check('... and the page says nothing of slk moving: the key line is the thread\'s', !(await js("/Keys held|on its own/.test(document.body.innerText)")) && (await keyline()).includes('jk Move'), await keyline());
state.msgs.push(gone);
push('thread', 'head');
await settle();
await tab.endHold();

// slk refusing the list says why in the picker.
mode = 'refuse';
await click('#m-2\\.0 .body p');
await key('r');
await settle(500);
k = await pickerState();
check('slk refusing the list says why, in the picker', k.open && k.none.startsWith('slk has switched to another workspace'), k);
await key('Escape');
mode = 'ok';

// ---------- what takes no reaction ----------
state.msgs.push({ ts: '6.0', uid: 'U9', who: 'Helper', t: '2:50', ap: 'PM', body: '<p>Only you can see this.</p>', reacts: [], ephemeral: true });
state.msgs.push({ ts: 'local:1', uid: 'U2', who: 'Rafa Linde', t: '', ap: '', body: '<p>On my way.</p>', reacts: [] });
push('thread', 'head');
await settle();
await key('G');
s = await sel();
check('a message still being sent has no buttons and no r', s.ids[0] === 'm-local:1' && s.bar.length === 1 && s.bar[0].length === 0 && !(await keyline()).includes('r React'), { s, k: await keyline() });
const n0 = posts.length;
await key('r');
await settle();
check('... and r there opens nothing', !(await pickerState()).open && posts.length === n0, await pickerState());
await key('k');
s = await sel();
check('a message only the reader sees has no React', s.ids[0] === 'm-6.0' && !s.bar[0].includes('react') && !(await keyline()).includes('r React'), { s, k: await keyline() });

// ---------- 1440 ----------
state.msgs.splice(-2, 2);
push('thread', 'head');
await settle();
await tab.endHold(); // slk took the selected message away: he goes on
await size(1440, 900);
await click('#m-3\\.0 .body p');
await key('r');
await settle(500);
const geo2 = await js(`(() => { const p = document.getElementById('emoji-picker').getBoundingClientRect(); const m = document.getElementById('m-3.0').getBoundingClientRect(); return { top: Math.round(p.top - m.bottom), right: Math.round(m.right - p.right) }; })()`);
check('1440: the picker opens under its message at its right edge', geo2.top === 12 && geo2.right === 0, geo2);
const fits = await js(`(() => { const p = document.getElementById('emoji-picker').getBoundingClientRect(); const s = document.getElementById('stream').getBoundingClientRect(); return { pop: Math.round(p.bottom), stream: Math.round(s.bottom) }; })()`);
check('1440: the messages scroll so the whole picker shows above the box', fits.pop <= fits.stream, fits);
await shot('1440-picker.png');
await key('Escape');
await mouse(5, 5, false);
await shot('1440-react-rest.png');
await size(760, 900);

const errors = consoleLines.filter((l) => !/favicon/.test(l) && !/emoji\?q=/.test(l) && !/ERR_INCOMPLETE_CHUNKED_ENCODING/.test(l));
check('no script errors', errors.length === 0, consoleLines);
done();
