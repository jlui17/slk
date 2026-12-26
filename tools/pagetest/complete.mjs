// The mention, channel and emoji lists in the reply box, the channel's
// box and the edit box: what opens them, their keys, what a pick puts in
// the box, and the box's buttons. The stub plays slk's side: it hands a
// box's lists over on complete-list and ranks with a plain prefix match
// (slk's own ranking and insert forms are held by Go tests,
// threadpage_complete_fork_test.go). Run on lib.mjs's stub and headless
// Chrome; every person and message is invented.
//
//   node tools/pagetest/complete.mjs   (tools/page-test.sh runs every check)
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
const people = [['Owen Pike', 'owen', ''], ['Olga Varga', 'olga.v', ''], ['ops-team', 'Group', '@'], ['Omar Daly', 'omar · not in this channel', ''], ['Nadia Brook', 'nadia', ''], ['here', 'Everyone in the channel who is active', '@'], ['Marit Solberg', 'marit', ''], ['Mei-Lin Castell', 'meilin', ''], ['maps-team', 'Group', '@']];
const channels = [['kiosk-app', '#'], ['kiosk-ops', 'private'], ['field-ops', '#']];
const emoji = [['tada', '🎉'], ['taco', '🌮'], ['taxi', '🚕'], ['thumbsup', '👍']];
let handed = { thread: 0, channel: 0 };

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
  answersMovers: true, // the check answers the edit's begin in its outcomes, as slk would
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
    res.end(JSON.stringify(rank(u.searchParams.get('list'), u.searchParams.get('q'))));
    return true;
  },
});
const posts = slk.posts;
// sent is what the page posted but the box's writes, its asks for a list
// and its asks of how a text will read (draft-preview, a read: box.js
// asks as he types, and once more for words sent before slk drew them).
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

// ---------- @ in the reply box ----------
await tab.click('#box');
await type('ask ');
let mark = posts.length;
await type('@');
await settle();
const asked = posts.slice(mark).filter((p) => p.type === 'complete-list');
check('@ at the start of a word asks slk for the thread box\'s lists, once', asked.length === 1 && asked[0].team === 'T1' && asked[0].channel === 'C1' && asked[0].thread === '1.0', asked);
let l = await list();
check('... and opens the list of people and groups above the box', l.open && l.lab === 'People and groups' && l.rows.length === 7 && l.at === 0, l);
check('while the list is open the key line offers Move, Choose, Close', JSON.stringify(await keyline()) === JSON.stringify(['↑↓ Move', '↵ Choose', 'Esc Close']), await keyline());
mark = searches.length;
await type('o');
await settle();
l = await list();
check('typing filters it: slk searches for what follows the @', searches.slice(mark).some((s) => s.box === 'thread' && s.list === 'mention' && s.q === 'o') && l.lab === 'People and groups matching “o”' && l.rows[0] === 'Owen Pike owen' && l.rows[2] === '@ ops-team Group', l);
await tab.shot('1440-mention.png');
await key('ArrowDown');
await key('ArrowDown');
check('↓ moves down the list', (await list()).at === 2, await list());
await key('p', { ctrl: true });
check('Ctrl+P moves up, as in slk', (await list()).at === 1, await list());
await key('n', { ctrl: true });
await key('ArrowUp');
check('Ctrl+N moves down, ↑ up', (await list()).at === 1, await list());
mark = posts.length;
await key('Enter');
await sleep(500);
let b = await boxState();
check('Enter puts the row in the box as slk does, the caret after it, and closes the list', b.value === 'ask @Olga Varga ' && b.caret === b.value.length && b.focused && !(await list()).open, { b, l: await list() });
check('... and sends nothing, but writes the text into slk\'s box', sent().length === 0 && posts.slice(mark).some((p) => p.type === 'draft' && p.text === 'ask @Olga Varga '), posts.slice(mark));

// ---------- where a list does not open, and what closes one ----------
await typeKeys('me@');
await settle();
check('@ inside a word opens nothing', !(await list()).open, await list());
await typeKeys(' #ki');
await settle();
l = await list();
check('# at the start of a word opens the channel list', l.open && l.lab === 'Channels matching “ki”' && l.rows.length === 2 && l.rows[1].startsWith('kiosk-ops'), l);
check('... a private channel with its lock', await js(`!!document.querySelector('.complete .row:nth-child(2) .g svg')`), null);
await key('ArrowLeft');
check('← closes it, as any key that moves the caret does in slk', !(await list()).open, await list());
await key('ArrowRight');
await key('Backspace');
await key('Backspace');
await type('ki');
check('a list closed stays closed when typing goes on', !(await list()).open, await list());
await key('Backspace');
await key('Backspace');
await key('Backspace');
await typeKeys('#');
await settle();
await typeKeys('k');
await settle();
await key('Backspace');
await key('Backspace');
await settle();
check('Backspace past the trigger closes the list', !(await list()).open, await list());
await typeKeys('#kiosk-a');
await settle();
await key('Tab');
await settle();
b = await boxState();
check('Tab picks, as in slk', b.value === 'ask @Olga Varga me@ #kiosk-app ' && b.focused, b);

// ---------- : and two letters ----------
await type('done :t');
await settle();
check('a colon and one letter opens nothing', !(await list()).open, await list());
await type('a');
await settle();
l = await list();
check('a colon and two letters opens the emoji list, each emoji drawn as slk draws it', l.open && l.lab === 'Emoji matching “ta”' && l.rows.join() === '🎉 :tada:,🌮 :taco:,🚕 :taxi:', l);
await tab.shot('1440-emoji.png');
await key('Escape');
b = await boxState();
check('Esc closes the list and nothing else: the box keeps the cursor and its text', !(await list()).open && b.focused && b.value.endsWith('done :ta'), b);
await type('c');
await settle();
check('after Esc, the next letter of the name opens the list again, as in slk', (await list()).open === true, await list());
// Held, Enter picks once: its repeats neither send nor pick again.
const sentBefore = sent().length;
await key('Enter', { repeat: 4 });
await settle();
b = await boxState();
check('Enter, held, picks :taco: once, which the box writes as the emoji, and sends nothing', b.value.endsWith('done 🌮 ') && sent().length === sentBefore, { b, sent: sent().slice(sentBefore) });
await type('x');
await key('Enter');
await settle();
check('with no list open, Enter sends', sent().at(-1)?.type === 'reply' && sent().at(-1).text.endsWith('🌮 x'), sent().at(-1));
state.outcomes.push([sent().at(-1).id, 'done']);
slk.push('outcomes');
await settle();

// ---------- the channel's box ----------
await tab.asReader('document.activeElement.blur()');
await key('h');
await key('i');
mark = posts.length;
await typeKeys('@n');
await settle();
const chanAsk = posts.slice(mark).find((p) => p.type === 'complete-list');
l = await list();
check('in the channel\'s box the list is the channel box\'s: asked with no thread, searched as the channel\'s', chanAsk && chanAsk.thread === '' && searches.at(-1).box === 'channel' && l.rows[0] === 'Nadia Brook nadia', { chanAsk, s: searches.at(-1), l });
await key('Enter');
check('... and a pick lands there', (await boxState('#col-chan textarea')).value === '@Nadia Brook ', await boxState('#col-chan textarea'));
await key('Escape');

// ---------- the mouse on a row ----------
// The mouse moves the keyboard's row, as in Jump: one row is lit, and
// Enter takes the one pointed at.
await tab.click('#box');
await typeKeys('@');
await settle();
const row3 = await js(`(() => { const r = document.querySelectorAll('.complete .row')[2].getBoundingClientRect(); return [Math.round(r.left + 60), Math.round(r.top + r.height / 2)]; })()`);
await tab.mouse(row3[0] - 4, row3[1], false);
await tab.mouse(row3[0], row3[1], false);
const lit = await js(`[...document.querySelectorAll('.complete .row')].map((r, i) => (getComputedStyle(r).backgroundColor !== 'rgba(0, 0, 0, 0)' ? i : -1)).filter((i) => i >= 0)`);
l = await list();
check('the mouse moving onto a row of the list puts the keyboard\'s row there: one row is lit', l.at === 2 && JSON.stringify(lit) === '[2]', { at: l.at, lit });
await key('Enter');
b = await boxState();
check('... and Enter takes the row pointed at', b.value === '@ops-team ' && b.focused, b);
await js(`(() => { const a = document.getElementById('box'); a.value = ''; a.dispatchEvent(new Event('input', { bubbles: true })); })()`);
await tab.mouse(5, 5, false);

// ---------- the box's buttons ----------
await tab.click('#box');
await js(`(() => { const a = document.getElementById('box'); a.value = 'thanks'; a.dispatchEvent(new Event('input', { bubbles: true })); })()`);
const tools = await js(`[...document.querySelectorAll('#box-shell .tools .tool')].map((b) => b.getAttribute('aria-label'))`);
check('the box has an emoji button, a mention button, an attach button and a preview button', JSON.stringify(tools) === JSON.stringify(['Emoji', 'Mention someone', 'Attach a file', 'Preview the draft']), tools);
await tab.click('#box-shell .tool[data-list="mention"]');
await settle();
l = await list();
b = await boxState();
check('the mention button puts @ in at the caret, after a space, and opens the list', b.value === 'thanks @' && b.focused && l.open && l.lab === 'People and groups', { b, l });
// While its list is open the button looks on, as Preview does.
const toolsOn = () => js(`(() => { const bg = (b) => getComputedStyle(b).backgroundColor; const off = bg(document.querySelector('#box-shell .dp-tool')); return [...document.querySelectorAll('#box-shell .tool[data-list]')].filter((b) => b.classList.contains('on') && bg(b) !== off).map((b) => b.dataset.list).join(); })()`);
check('... and while its list is open the mention button looks on', (await toolsOn()) === 'mention', await toolsOn());
// A second click on the button closes what the first opened.
await tab.click('#box-shell .tool[data-list="mention"]');
await settle();
l = await list();
b = await boxState();
check('a second click on the mention button closes its list and takes the @ back out', b.value === 'thanks' && b.focused && !l.open, { b, l });
check('... and the button no longer looks on', (await toolsOn()) === '', await toolsOn());
await tab.click('#box-shell .tool[data-list="mention"]');
await settle();
await key('Escape');
await tab.click('#box-shell .tool[data-list="emoji"]');
await settle();
l = await list();
b = await boxState();
check('the emoji button puts a colon in and opens the emoji list before two letters', b.value === 'thanks @ :' && l.open && l.lab === 'Emoji' && l.rows.length === 4, { b, l });
check('... and while its list is open the emoji button looks on, and the mention button does not', (await toolsOn()) === 'emoji', await toolsOn());
await tab.click('#box-shell .tool[data-list="emoji"]');
await settle();
l = await list();
b = await boxState();
check('a second click on the emoji button closes its list and takes the colon back out', b.value === 'thanks @' && b.focused && !l.open, { b, l });
check('... and the emoji button no longer looks on', (await toolsOn()) === '', await toolsOn());
await tab.click('#box-shell .tool[data-list="emoji"]');
await settle();
await type('th');
await settle();
await key('Enter');
check('... which then filters and picks as typed', (await boxState()).value === 'thanks @ 👍 ', await boxState());
await shot('1440-box-tools.png');

// ---------- the edit box ----------
// He lets go of the reply box: slk's keyboard is in the thread, where the
// box was (page.js, followCursor), and k selects his message there.
await tab.asReader('document.activeElement.blur()');
await key('k');
await key('E');
await settle();
const begin = posts.filter((p) => p.type === 'begin-edit').at(-1);
state.edit = [begin.id, '3.0', 'I can look after the standup.'];
state.outcomes.push([begin.id, 'done']);
slk.push('edit', 'outcomes');
await settle();
mark = posts.length;
await typeKeys(' cc @ow');
await settle();
l = await list();
check('the edit box completes too, from the thread box\'s lists', l.open && l.rows[0] === 'Owen Pike owen' && posts.slice(mark).some((p) => p.type === 'complete-list' && p.thread === '1.0'), l);
await key('Enter');
const ed = await js(`(() => { const a = document.querySelector('.editor textarea'); return { value: a.value, open: !!a.closest('.msg') }; })()`);
check('... Enter there picks and does not save', ed.open && ed.value === 'I can look after the standup. cc @Owen Pike ' && !posts.slice(mark).some((p) => p.type === 'edit'), { ed, p: posts.slice(mark) });

// ---------- Esc closes the innermost thing first ----------
// The completion list, then the picker, then the box, then the view.
const editOpen = () => js(`!!document.querySelector('.editor textarea')`);
const searchOpen = () => js(`!!document.querySelector('#col-chan .search-head')`);
const pickerOpen = () => js(`(() => { const p = document.getElementById('emoji-picker'); return !!p && !p.hidden; })()`);
await typeKeys('@ow');
await settle();
await key('Escape');
check('Esc in the edit box: the list closes, the edit stays open', !(await list()).open && (await editOpen()), await list());
await key('Escape');
await settle();
check('... the next Esc cancels the edit', !(await editOpen()), null);
await key('f', { ctrl: true });
await settle();
check('Ctrl+F shows search in the conversation column', await searchOpen(), null);
await tab.click('#box');
await typeKeys('@o');
await settle();
await key('Escape');
b = await boxState();
check('Esc in the thread box with search showing: the list closes, the box keeps the keyboard, search stays', !(await list()).open && b.focused && (await searchOpen()), b);
await key('Escape');
b = await boxState();
check('... the next Esc stops writing, search stays', !b.focused && (await searchOpen()), b);
await key('r');
await settle();
const pickerWas = await pickerOpen();
await key('Escape');
await settle();
check('... r opens the emoji picker, and Esc closes the picker alone', pickerWas && !(await pickerOpen()) && (await searchOpen()), { pickerWas });
await key('h');
await key('Escape');
await settle();
check('... in the search column, Esc goes back to the conversation', !(await searchOpen()), null);

// ---------- 760 ----------
await size(760, 900);
await key('Escape');
await settle();
await tab.click('#box');
await js(`(() => { const a = document.getElementById('box'); a.value = 'No objection. I will write the rollout note with '; a.dispatchEvent(new Event('input', { bubbles: true })); })()`);
await typeKeys('@m');
await settle();
await shot('760-mention.png');
await key('Escape');
await js(`(() => { const a = document.getElementById('box'); a.value = 'No objection '; a.dispatchEvent(new Event('input', { bubbles: true })); })()`);
await type(':ta');
await settle();
await shot('760-emoji.png');
await key('Escape');
await js(`(() => { const a = document.getElementById('box'); a.value = 'No objection. I will write the rollout note and post it in #kiosk-app'; a.dispatchEvent(new Event('input', { bubbles: true })); })()`);
await settle();
await shot('760-typing.png');

// ---------- a click outside the list ----------
// The list is the box's own and no layer. A click anywhere outside it
// and its box closes it and leaves the text as typed, as in the Slack
// app: one that takes the cursor out of the box (on a message, on a
// header), and one on empty ground outside the columns, which moves no
// cursor (page.js), so the box keeps it. The key line's own hints for
// the list (Choose, Close) are the list's keys, pressed: a click on
// Choose still picks.
await size(1440, 900);
const emptyGround = await js(`(() => { for (let y = innerHeight - 60; y > 20; y -= 16) for (let x = 6; x < innerWidth - 6; x += 16) { const at = document.elementFromPoint(x, y); if (at && !at.closest('.col, #keyline, .complete, button, a, input, textarea, label, article.msg') && !slk.acting(at)) return [x, y]; } return null; })()`);
const pointOf = (selector) => js(`(() => { const r = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect(); return r?.width ? [Math.round(r.left + Math.min(r.width / 2, 60)), Math.round(r.top + r.height / 2)] : null; })()`);
const openEmojiList = async () => {
  await tab.click('#box'); // the box shows its buttons while it has the cursor
  await tab.click('#box-shell .tool[data-list="emoji"]');
  await settle();
};
const outsideList = [];
for (const [name, at] of [["a thread message's text", await pointOf('#thread article.msg .body p')], ["a channel message's text", await pointOf('#channel article.msg .body p')], ["the thread's header", await pointOf('#head .head-in')], ['empty ground outside the columns', emptyGround]]) {
  await openEmojiList();
  const opened = (await list()).open;
  const typed = (await boxState()).value;
  if (at) await tab.mouse(at[0], at[1], true);
  await settle();
  const after = await boxState();
  outsideList.push({ name, at, opened, open: (await list()).open, box: after.focused, kept: after.value === typed });
  if ((await list()).open) await key('Escape');
}
const tookCursor = outsideList.filter((o) => o.name !== 'empty ground outside the columns');
check('a click that takes the cursor out of the box (on a message, on a header) closes its list and leaves the text as typed', tookCursor.every((o) => o.at && o.opened && !o.open && !o.box && o.kept), tookCursor);
const onGround = outsideList.filter((o) => o.name === 'empty ground outside the columns');
check('a click on empty ground outside the columns closes the list too: the text stays as typed and the box keeps the cursor', onGround.length === 1 && onGround.every((o) => o.at && o.opened && !o.open && o.box && o.kept), onGround);
await openEmojiList();
const beforeChoose = { open: (await list()).open, value: (await boxState()).value };
const choose = await js(`(() => { const b = [...document.querySelectorAll('#hints button')].find((x) => x.textContent.includes('Choose')); const r = b?.getBoundingClientRect(); return r?.width ? [r.left + r.width / 2, r.top + r.height / 2] : null; })()`);
if (choose) await tab.mouse(choose[0], choose[1], true);
await settle();
const afterChoose = { open: (await list()).open, value: (await boxState()).value, focused: (await boxState()).focused };
check('a click on Choose in the key line still picks the row: the list closes, the emoji is in the box, the box keeps the cursor', beforeChoose.open && !!choose && !afterChoose.open && afterChoose.focused && !/\p{Extended_Pictographic} /u.test(beforeChoose.value) && /\p{Extended_Pictographic} /u.test(afterChoose.value), { beforeChoose, choose, afterChoose });
if ((await list()).open) await key('Escape');

const errors = tab.scriptErrors();
check('no script errors', errors.length === 0, errors);
done();
// page-test: areas=composer
