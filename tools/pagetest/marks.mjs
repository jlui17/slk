// slk's marks on the page (marks.js): m then a letter on the selected
// message or the list's row, ' and the marks list (a letter or Enter
// jumps, Backspace deletes, '' goes back), ' waiting alone when slk's
// show_jump_overlay is off, the ⋯ menu's Marks row, and where slk's
// answers show. The stub plays slk with invented content: the parts
// start from fixture/merged/thread, and the marks part is built here.
//
//   node tools/pagetest/marks.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, esc, fixture, confirmed, confirms } from './lib.mjs';

const fx = (name) => fs.readFileSync(fixture('merged', 'thread', name), 'utf8');
const P = '1764927660.000100'; // the thread's first message
const R = '1764928680.000100'; // a reply
const THREAD = `C1/${P}`;

// ---------- the stub slk ----------
const state = {
  outcomes: [], // [id, state, reason]
  refuse: '', // the next action is refused with this reason
  jumpList: true,
  listed: false,
  rows: [
    { letter: 'a', where: '#kiosk-app', author: 'Owen Pike', at: `T1 ${THREAD} ${R}`, excerpt: 'Reproduced on kiosk 4: the queue empties after the reconnect.' },
    { letter: 'c', where: '@Ines Okafor', author: 'Ines Okafor', at: 'T1 D1/ 5.0', excerpt: '<img src=x onerror=alert(1)> is what the bot sent, word for word, in a very long message that runs on past the edge of the list' },
    { letter: 'B', where: '#launch-checklist', author: '', at: 'T1 C2/ ', excerpt: '' },
  ],
  landed: 0,
  landedAt: '',
  dropReply: false, // the thread part leaves the reply out
};
const marksPart = () => `<div data-team="T1"${state.jumpList ? ' data-jump-list' : ''}${state.listed ? ' data-listed' : ''} data-landed="${state.landed}" data-landed-at="${esc(state.landedAt)}">`
  + (state.listed ? state.rows.map((r) => `<i data-letter="${r.letter}" data-where="${esc(r.where)}" data-author="${esc(r.author)}" data-at="${esc(r.at)}">${esc(r.excerpt)}</i>`).join('') : '')
  + '</div>';
const parts = {
  list: () => fx('list.html'),
  'channel-head': () => fx('channel-head.html'),
  channel: () => fx('channel.html'),
  'channel-box': () => fx('channel-box.html'),
  head: () => fx('head.html'),
  thread: () => (state.dropReply ? fx('thread.html').replace(new RegExp(`<article class="msg[^"]*" id="m-${R.replace('.', '\\.')}".*?</article>`), '') : fx('thread.html')),
  box: () => fx('box.html'),
  links: () => fx('links.html'),
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>',
  commands: () => `<div data-workspace="Tidewater Bikes"><i data-col="channel" data-place="T1 C1/" data-where="in #kiosk-app"></i><i data-col="thread" data-place="T1 ${THREAD}" data-where="in #kiosk-app"></i></div>`,
  marks: marksPart,
};
const all = Object.keys(parts);
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: all,
  action(b, res) {
    res.statusCode = 202;
    res.end();
    if (state.refuse) {
      state.outcomes.push([b.id, 'refused', state.refuse]);
      state.refuse = '';
    } else {
      state.outcomes.push([b.id, 'done', '']);
      if (b.type === 'marks-list') state.listed = true;
      if (b.type === 'delete-mark') state.rows = state.rows.filter((r) => r.letter !== b.letter);
      if (b.type === 'jump-to-mark' || b.type === 'back-jump') {
        state.landed++;
        state.landedAt = b.type === 'back-jump' ? 'T1 C1/ 1764929160.000100' : state.rows.find((r) => r.letter === b.letter)?.at || '';
      }
    }
    setTimeout(() => s.push(...all), 30);
  },
});

const page = await browser({ width: 1440, height: 900 });
await page.open(s.url);
await sleep(500);
const settle = () => sleep(300);
const { js } = page;
const postsOf = (type) => s.posts.filter((p) => p.type === type);
const lastPost = () => s.posts.at(-1) || {};
const keyline = () => js(`[...document.getElementById('hints').children].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))`);
const isOpen = (name) => js(`!!slk.layers.find((l) => l.name === ${JSON.stringify(name)})?.open()`);
const sel = (id) => page.asReader(`(() => { const el = document.getElementById(${JSON.stringify(id)}); slk.focusColumn?.(el.closest('.stream-in')); select(el); el.scrollIntoView({ block: 'center' }); document.activeElement?.blur?.(); slk.keyline(); })()`);
const noteUnder = (id) => js(`document.getElementById(${JSON.stringify(id)})?.querySelector('.main > .note')?.textContent || ''`);
const selected = () => js('slk.selected()?.id || ""');

// ---------- m on a message ----------

await page.key('m');
await settle();
check('m with no message selected says so under the header and waits for nothing', !(await isOpen('marks-wait'))
  && (await js("[...document.querySelectorAll('.move-note')].map((n) => n.textContent).join('')")).startsWith('Select a message first'), await keyline());

await sel(`m-${R}`);
let n = s.posts.length;
await page.key('m');
const waitLine = await keyline();
check('m waits for a letter: the key line says what it waits for and how to stop', await isOpen('marks-wait')
  && waitLine.some((h) => h.includes('a–z') && h.includes('until slk quits')) && waitLine.some((h) => h.includes('A–Z')) && waitLine.some((h) => h.includes('Esc')) && s.posts.length === n, waitLine);
await page.shot('marks-wait-1440.png');
await page.key('a');
await settle();
let p = lastPost();
check('then a marks the selected reply, naming the workspace, thread and message', p.type === 'set-mark' && p.letter === 'a' && p.team === 'T1'
  && p.channel === 'C1' && p.thread === P && p.message === R && !(await isOpen('marks-wait')), p);
check("slk's done shows in a toast, and nothing under the message", (await confirms(page, "Marked as a. Press ' then a to come back here.")) && !(await noteUnder(`m-${R}`)), { toasts: await confirmed(page), note: await noteUnder(`m-${R}`) });

await page.key('m');
// Shift goes down on its own first, as on a keyboard.
await page.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16, modifiers: 8 });
await page.key('A', { shift: true });
await settle();
check('m then Shift+A sets mark A', lastPost().type === 'set-mark' && lastPost().letter === 'A', lastPost());

for (const [k, opts, what] of [['Escape', {}, 'Esc'], ['1', {}, 'a digit'], ['?', {}, '?'], ['p', { ctrl: true }, 'Ctrl+P']]) {
  n = s.posts.length;
  await page.key('m');
  await page.key(k, opts);
  await settle();
  check(`m then ${what} ends the wait and does nothing else`, s.posts.length === n && !(await js('slk.layers.filter((l) => l.open()).map((l) => l.name)')).length, s.posts.slice(n));
}

state.refuse = 'That message is no longer in the thread, so nothing was sent.';
await page.key('m');
await page.key('d');
await settle();
check("slk's refusal shows under the message, as a refusal", (await noteUnder(`m-${R}`)) === state.outcomes.at(-1)[2]
  && await js(`document.getElementById('m-${R}').querySelector('.main > .note').dataset.kind`) === 'refused');

// A waiting m whose message leaves the page ends, and the next key marks
// nothing.
await page.key('m');
state.dropReply = true;
s.push('thread');
await settle();
const ended = !(await isOpen('marks-wait'));
n = postsOf('set-mark').length;
await page.key('Q', { shift: true });
await settle();
check('a waiting m whose message left the page ends, and the next letter marks nothing', ended && postsOf('set-mark').length === n, { ended });
await goOn();
state.dropReply = false;
s.push('thread');
await settle();

// goOn ends a hold (page.js): when slk changed where the reader's keys go
// with no act of his (here, the check's own scripts did), he goes on, as
// the key line says, with Esc.
async function goOn() {
  await page.asReader('0'); // a key of his own (Shift) shows the hold
  await page.endHold();
}

// m's wait holds only while what it marks is still the selected message
// and on screen: once either changes, the wait ends and the letter marks
// nothing. scrollAway scrolls el's column until none of el shows.
const scrollAway = (expr) => js(`(() => {
  const el = ${expr};
  let a = el.parentElement;
  while (a && !/(auto|scroll)/.test(getComputedStyle(a).overflowY)) a = a.parentElement;
  a.scrollTop = 0;
  if (slk.ask.onScreen(el)) a.scrollTop = a.scrollHeight;
  return !slk.ask.onScreen(el);
})()`);
for (const [what, away, short] of [
  ['the selection moves to another message', () => page.asReader(`(select(document.getElementById('m-${P}')), slk.selected()?.id === 'm-${P}')`)],
  ['its message scrolls out of view', () => scrollAway(`document.getElementById('m-${R}')`), 300],
]) {
  await page.size(1440, short || 900); // short: the column scrolls
  await goOn();
  await sel(`m-${R}`);
  await page.key('m');
  const waited = await isOpen('marks-wait');
  const moved = await away();
  await settle();
  const ended = !(await isOpen('marks-wait'));
  n = postsOf('set-mark').length;
  await page.key('Q', { shift: true });
  await settle();
  check(`a waiting m ends when ${what}, and the next letter marks nothing`, waited && moved && ended && postsOf('set-mark').length === n, { waited, moved, ended, sent: postsOf('set-mark').slice(n) });
}
await page.size(1440, 900);

// ---------- m on a list row ----------

await goOn();
await page.key('h'); // the thread to the channel
await page.key('h'); // the channel to the list
await page.key('j');
const row = await js("document.querySelector('#list .lrow.kb')?.dataset.id || ''");
await page.key('m');
const rowLine = await keyline();
await page.key('b');
await settle();
p = lastPost();
check("in the list, m then b marks the keyboard's conversation", row && p.type === 'set-channel-mark' && p.channel === row && p.letter === 'b' && p.team === 'T1'
  && rowLine.some((h) => h.includes('until slk quits')), { row, p, rowLine });
check("slk's done shows in a toast, and nothing under the list", (await confirmed(page)).some((t) => /^Marked .+ as b\. Press ' then b to come back\.$/.test(t)) && !(await js("document.querySelector('#list .ls-note').textContent")), await confirmed(page));
await page.key('l');
await page.key('l');

// In the list too: once the keyboard's conversation changes, the
// keyboard leaves the list or the row scrolls out of view, m's wait ends
// and the letter marks nothing.
for (const [what, away, short] of [
  ["the list's keyboard moves to another conversation", () => js("(() => { const kb = document.querySelector('#list .lrow.kb'); slk.list.at([...document.querySelectorAll('#list .lrow')].find((r) => r !== kb && !r.dataset.view)); return document.querySelector('#list .lrow.kb') !== kb; })()")],
  ['the keyboard leaves the list', () => js('(slk.list.leave(), !slk.list.active())')],
  // The list's seven rows fit the window, so room below them lets the
  // list scroll.
  ['its row scrolls out of view', async () => {
    await js("document.getElementById('list').append(Object.assign(document.createElement('div'), { id: 'room', style: 'flex: none; height: 3000px' }))");
    return scrollAway("document.querySelector('#list .lrow.kb')");
  }],
]) {
  await page.size(1440, short || 900);
  await goOn();
  await page.asReader('slk.list.enter()');
  await page.key('m');
  const waited = await isOpen('marks-wait');
  const moved = await away();
  await settle();
  const ended = !(await isOpen('marks-wait'));
  n = postsOf('set-channel-mark').length;
  await page.key('b');
  await settle();
  check(`in the list, a waiting m ends when ${what}, and the next letter marks nothing`, waited && moved && ended && postsOf('set-channel-mark').length === n, { waited, moved, ended, sent: postsOf('set-channel-mark').slice(n) });
}
await page.size(1440, 900);
await js("document.getElementById('room')?.remove(); document.getElementById('list').scrollTop = 0; slk.list.active() && slk.list.leave()");
await goOn();

// ---------- ' and the marks list ----------

await sel(`m-${P}`);
await page.key("'");
await settle();
const listLine = await keyline();
check("' opens the marks list, asks slk for the marks and shows them", await isOpen('marks-list') && lastPost().type === 'marks-list'
  && (await js("[...document.querySelectorAll('.marks-row')].map((r) => r.querySelector('kbd').textContent).join('')")) === 'acB', listLine);
check("the list's key line: a letter jumps, Backspace deletes, Esc closes", ['Jump to that mark', 'Delete', 'Close'].every((w) => listLine.some((h) => h.includes(w))), listLine);
// Its order is its rank: moving and Enter's jump before Backspace's
// delete, so a narrow line gives up Delete first.
check("the list's key line, in order: the letters, Move, ↵ Jump, ⌫ Delete, ' Back, Esc Close", JSON.stringify(listLine) === JSON.stringify(['a–zA–Z Jump to that mark', '↑↓ Move', '↵ Jump', '⌫ Delete', "' Back", 'Esc Close']), listLine);
check("the list's shade is its own: a script that finds Jump's shade finds only Jump's", await js("document.querySelectorAll('.jump-shade').length === 1 && !document.querySelector('.marks-shade').hidden"));
check('the list over the columns: the page reports nothing seen', s.looks.at(-1)?.seen.length === 0, s.looks.at(-1));
check("a message's text stays text in the list", await js("!document.querySelector('.marks-shade img') && [...document.querySelectorAll('.marks-row .sub')][1].textContent.startsWith('Ines Okafor: <img')"));
check('a long row is cut with an ellipsis inside the panel', await js(`(() => { const s = [...document.querySelectorAll('.marks-row .sub')][1]; const p = document.querySelector('.marks-shade .jump-panel').getBoundingClientRect(); return s.scrollWidth > s.clientWidth && s.getBoundingClientRect().right <= p.right && getComputedStyle(s).textOverflow === 'ellipsis'; })()`));
await page.shot('marks-list-1440.png');

await page.key('ArrowDown');
await page.key('ArrowDown');
await page.key('Backspace');
await settle();
p = lastPost();
check('↓ ↓ then Backspace deletes mark B, naming the place its row showed', p.type === 'delete-mark' && p.letter === 'B'
  && p.shown?.team === 'T1' && p.shown?.channel === 'C2' && p.shown?.thread === '' && p.shown?.message === ''
  && (await js("[...document.querySelectorAll('.marks-row kbd')].map((k) => k.textContent).join('')")) === 'ac' && await isOpen('marks-list'), p);

state.refuse = 'Mark q is not set.';
await page.key('q');
await settle();
check("a refused jump says why in the list, which stays open", await isOpen('marks-list')
  && (await js("document.querySelector('.marks-shade .jump-note').textContent")) === 'Mark q is not set.' && lastPost().letter === 'q');
// A jump moves the keys, but slk refused it in its own commit with its
// place as it was: the keys stay where he chose (page.js, settles).
check('... and, slk\'s place as it was, holds nothing', !(await js('slk.holding()')), null);

await page.key('a');
await settle();
p = lastPost();
check('a in the list jumps to mark a, from the selected message', p.type === 'jump-to-mark' && p.letter === 'a' && p.team === 'T1'
  && p.from?.channel === 'C1' && p.from?.thread === P && p.from?.message === P, p);
check('once slk jumped, the list closes and the page selects the marked message', !(await isOpen('marks-list')) && await selected() === `m-${R}`, await selected());

await page.key("'");
await settle();
await page.key("'");
await settle();
p = lastPost();
check("'' goes back, from the message the jump selected", p.type === 'back-jump' && p.from?.message === R && !(await isOpen('marks-list'))
  && await selected() === 'c-1764929160.000100', { p, sel: await selected() });

// Enter jumps to the keyboard's row, a click on a row jumps, and its ×
// deletes.
await page.key("'");
await settle();
await page.key('ArrowDown');
await page.key('Enter');
await settle();
check("Enter jumps to the keyboard's row", lastPost().type === 'jump-to-mark' && lastPost().letter === 'c');
await page.key("'");
await settle();
await page.click('.marks-row:nth-child(1) .del');
await settle();
check("a click on a row's × deletes it", lastPost().type === 'delete-mark' && lastPost().letter === 'a' && await isOpen('marks-list'), lastPost());
await page.click('.marks-row:nth-child(1)');
await settle();
check('a click on a row jumps to it', lastPost().type === 'jump-to-mark' && lastPost().letter === 'c', lastPost());
state.rows = [
  { letter: 'a', where: '#kiosk-app', author: 'Owen Pike', at: `T1 ${THREAD} ${R}`, excerpt: 'Reproduced on kiosk 4: the queue empties after the reconnect.' },
  { letter: 'c', where: '@Ines Okafor', author: 'Ines Okafor', at: 'T1 D1/ 5.0', excerpt: 'Can you check the dock at 4?' },
  { letter: 'B', where: '#launch-checklist', author: '', at: 'T1 C2/ ', excerpt: '' },
];

// ---------- the ⋯ menu, All keys, Esc ----------

await page.key('Escape');
await sel(`m-${R}`);
// The reader's own clicks (page.asReader).
await page.asReader("document.querySelector('#head .cmd-more').click()");
await page.asReader("[...document.querySelectorAll('.cmd-menu .cmd-item')].find((b) => b.textContent.startsWith('Marks'))?.click()");
await settle();
check("the ⋯ menu's Marks row opens the list", await isOpen('marks-list') && !(await isOpen('commands')));
// The mouse moves the keyboard's row, as in Jump: one row is lit.
const other = await js("(() => { const rows = [...document.querySelectorAll('.marks-row')]; const i = rows.findIndex((r) => !r.classList.contains('at')); const r = rows[i].getBoundingClientRect(); return { i, x: Math.round(r.left + 80), y: Math.round(r.top + r.height / 2) }; })()");
await page.mouse(5, 5, false); // it comes from outside the row: a mouse that rests on a row and moves within it enters none
await page.mouse(other.x, other.y, false);
const litMarks = await js("[...document.querySelectorAll('.marks-row')].map((r, i) => ({ i, at: r.classList.contains('at'), sel: r.getAttribute('aria-selected'), lit: getComputedStyle(r).backgroundColor !== 'rgba(0, 0, 0, 0)' })).filter((r) => r.at || r.lit || r.sel === 'true')");
check("the mouse moving onto another row of the marks list puts the keyboard's row there: one row is lit", litMarks.length === 1 && litMarks[0].i === other.i && litMarks[0].at && litMarks[0].lit && litMarks[0].sel === 'true', { other, litMarks });
await page.mouse(5, 5, false);
await page.key('Escape');
check('Esc closes the list', !(await isOpen('marks-list')));
await page.key('?');
check('All keys lists the marks keys in a group of their own', await js("[...document.querySelectorAll('.allkeys section')].some((g) => g.querySelector('h3').textContent === 'Marks' && /Mark the selected message/.test(g.textContent) && /Back to where the last jump left/.test(g.textContent))"));
await page.key('Escape');

// ---------- ' with show_jump_overlay off ----------

state.jumpList = false;
s.push('marks');
await settle();
n = s.posts.length;
await page.key("'");
const jumpLine = await keyline();
check("with slk's jump list off, ' waits for a letter and says so", await isOpen('marks-wait') && !(await isOpen('marks-list'))
  && jumpLine.some((h) => h.includes('Jump to that mark')) && s.posts.length === n, jumpLine);
await page.key('c');
await settle();
check('then c jumps to mark c', lastPost().type === 'jump-to-mark' && lastPost().letter === 'c');
await page.key('`');
await page.key("'");
await settle();
check('` then \' goes back', lastPost().type === 'back-jump');
n = s.posts.length;
await page.key("'");
await page.key('Escape');
await settle();
check("' then Esc does nothing", s.posts.length === n && !(await isOpen('marks-wait')));
state.jumpList = true;
s.push('marks');
await settle();

// ---------- a narrow window ----------

await page.size(760, 900);
await goOn(); // at 760 the thread took the channel's place under the reader's keys
await sel(`m-${R}`);
await page.key('m');
const narrow = await keyline();
check('at 760 the wait still names its letters and Esc', narrow.some((h) => h.includes('a–z')) && narrow.some((h) => h.includes('Esc')), narrow);
await page.shot('marks-wait-760.png');
await page.key('Escape');
await page.key("'");
await settle();
check('at 760 the list fits the window', await js("(() => { const p = document.querySelector('.marks-shade .jump-panel').getBoundingClientRect(); return p.left >= 0 && p.right <= innerWidth; })()"));
// A layer's Esc is the last hint a narrow line drops: the hints before
// it give way first.
const narrowList = await keyline();
check('at 760 the list\'s key line has no room for all six hints, and still ends with "Esc Close"', narrowList.length < 6 && narrowList.at(-1) === 'Esc Close', narrowList);
check('... and keeps "↵ Jump": Delete and Back give way first', narrowList.includes('↵ Jump') && !narrowList.includes('⌫ Delete'), narrowList);
await page.shot('marks-list-760.png');
await page.key('Escape');

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
