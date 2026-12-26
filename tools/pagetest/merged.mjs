// The three columns together (fixture/merged): the list, the channel and
// the thread, keys across them, and actions on a channel message. Run on
// lib.mjs's stub and headless Chrome; every person and message is
// invented.
//
//   node tools/pagetest/merged.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import path from 'node:path';
import { stub, browser, check, done, sleep, esc, fixture } from './lib.mjs';

const FIX = fixture('merged');
const ids = Object.fromEntries(fs.readFileSync(path.join(FIX, 'ids.txt'), 'utf8').trim().split('\n').map((l) => l.split(' ')));

// ---------- the stub slk ----------
const state = { scene: 'thread', outcomes: [], edit: '', emojiGen: 0 };
const EMOJI = { used: 2, emoji: [['thumbsup', '👍'], ['eyes', '👀'], ['tada', '🎉'], ['white_check_mark', '✅'], ['rocket', '🚀'], ['bike', '🚲'], ['wrench', '🔧'], ['receipt', '🧾'], ['clock3', '🕒']].map(([name, g]) => ({ name, react: name, html: g })) };
const part = (name) => {
  if (name === 'outcomes') return '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>';
  if (name === 'edit') return state.edit;
  if (name === 'emoji') return state.emojiGen ? `<i data-gen="${state.emojiGen}"></i>` : '';
  const f = path.join(FIX, state.scene, `${name}.html`);
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
};
const versions = {};
const posts = [];
function push(...names) {
  slk.push(...names);
}
const ALL = ['head', 'thread', 'box', 'outcomes', 'links', 'list', 'channel-head', 'channel', 'channel-box', 'gone', 'edit', 'emoji'];
const served = [...ALL];
const slk = await stub({
  part,
  versions, parts: served,
  other: (name, req, res) => {
    if (req.method !== 'GET' || !name.startsWith('emoji')) return false;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(EMOJI));
    return true;
  },
  action: (b, res) => {
    posts.push(b);
    res.statusCode = 202;
    res.end();
    if (b.type === 'emoji-list') { state.emojiGen++; state.outcomes.push([b.id, 'done']); push('emoji', 'outcomes'); }
    if (b.type === 'begin-edit') {
      const text = { [ids.own]: 'I can take the card reader checks this afternoon.', [ids.reply]: 'I can reproduce it. The queue is dropped when the app restarts.' }[b.message] || '';
      state.edit = `<div data-id="${esc(b.id)}" data-message="${esc(b.message)}">${esc(text)}</div>`;
      state.outcomes.push([b.id, 'done']);
      push('edit', 'outcomes');
    }
  },
});
const pageURL = slk.url;

// ---------- headless Chrome over the DevTools protocol ----------
const tab = await browser({ width: 1440, height: 900 });
const { js, type, mouse, shot, size, consoleLines } = tab;
const key = async (k, o) => { await tab.key(k, o); await settle(); };
const click = async (sel) => { await tab.click(sel, { scroll: true }); await settle(); };
async function settle() { await sleep(200); }
const q = (s) => JSON.stringify(s);
const cid = (ts) => `#c-${ts.replace('.', '\\.')}`;
const mid = (ts) => `#m-${ts.replace('.', '\\.')}`;
const keyline = () => js(`[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))`);
// where: the keyboard's place: 'list', 'channel' or 'thread'.
const where = () => js(`document.getElementById('frame').classList.contains('list-keys') ? 'list' : slk.col.id`);
const sel = () => js(`[...document.querySelectorAll('.msg.sel')].map((e) => e.id + (e.classList.contains('act') ? '*' : '') + ':' + [...e.querySelectorAll(':scope > .acts button')].map((b) => b.dataset.action).join(','))`);
// last is the page's last post but an ask of how a text will read
// (draft-preview, a read: an edit's save asks once more for words slk
// has not drawn yet).
const last = () => posts.filter((p) => p.type !== 'draft-preview').at(-1);
function answer(id, st, why = '') { state.outcomes.push([id, st, why]); push('outcomes'); }
async function scene(name) { state.scene = name; push(...ALL); await sleep(400); }

await size(1440, 900);
await tab.open(pageURL);
await tab.seen();

// ---------- 1440: list, channel and thread ----------
const cols = () => js(`(() => { const d = (id) => getComputedStyle(document.getElementById(id)).display; return { list: document.getElementById('list').offsetWidth, chan: d('col-chan'), main: d('col-main') }; })()`);
let c = await cols();
check('1440 with a thread: the list, the channel and the thread show', c.list > 0 && c.chan !== 'none' && c.main !== 'none', c);
check('the keyboard starts in the thread slk opened', (await where()) === 'thread', await where());
await shot('1440-list-channel-thread.png');

// ---------- keys across the three columns ----------
// h and l read as one pair in the key line, as in All keys, whichever
// column each goes to.
const onePair = (line) => line.filter((h) => h === 'hl Columns').length === 1 && !line.some((h) => /^[hl] /.test(h));
check('in the thread, the key line names h and l as one pair', onePair(await keyline()), await keyline());
await key('h');
check('h: thread to channel', (await where()) === 'channel', await where());
await key('h');
check('h: channel to list', (await where()) === 'list', await where());
const listLine = await keyline();
await key('h');
check('h at the list stays there, as slk stops at its sidebar', (await where()) === 'list', await where());
await key('l');
check('l: list to channel', (await where()) === 'channel', await where());
await key('l');
check('l: channel to thread', (await where()) === 'thread', await where());
await key('l');
check('l: thread round to the list, as slk\'s l goes round', (await where()) === 'list', await where());
await key('ArrowRight');
check('→ does what l does', (await where()) === 'channel', await where());
await key('ArrowLeft');
check('← does what h does', (await where()) === 'list', await where());
check('in the list the key line reads Move, Open, l Columns, Jump, Filter, Hide list', q(listLine) === q(['jk Move', '↵ Open', 'l Columns', 'Ctrl+P Jump', '/ Filter', 'Ctrl+B Hide list']), listLine);
await key('l');

// ---------- the key line's order is the same in every state ----------
const order = (line) => line.map((h) => h.split(' ').slice(1).join(' '));
const restLine = await keyline();
await key('k');
const selLine = await keyline();
const rank = (line, a, b) => line.indexOf(a) < line.indexOf(b);
check('in the channel, Move leads with or without a selected message', restLine[0] === 'jk Move' && selLine[0] === 'jk Move', { restLine, selLine });
check('... and the hints both lines share keep one order', order(restLine).filter((h) => order(selLine).includes(h)).join('|') === order(selLine).filter((h) => order(restLine).includes(h)).join('|'), { restLine, selLine });
await key('l');
const threadRest = await keyline();
check('in the thread too: Move, then the actions, then the columns', threadRest[0] === 'jk Move' && rank(threadRest, 'i Reply', 'q Close thread') && rank(threadRest, 'q Close thread', 'hl Columns'), threadRest);
await key('h');

// ---------- an action on a channel message ----------
// The channel's own message: React, Open thread, Edit, Delete on its bar.
await click(`${cid(ids.own)} .body p`);
let s = await sel();
// P1.5: the t3 look's Slack view adds Pin (f) after Open thread.
const narrowSlack = await js("document.documentElement.dataset.look === 't3' && frameEl.dataset.view === 'slack'");
check('a click selects the channel message, with its full bar', s.some((x) => x.startsWith(`c-${ids.own}*:react,open-thread,${narrowSlack ? 'pin-here,' : ''}edit,delete`)), s);
await shot('1440-channel-selected-own.png');
await key('r');
const pick = () => js(`(() => { const p = document.getElementById('emoji-picker'); return { open: !p.hidden, in: p.parentElement.id, focused: document.activeElement === p.querySelector('input'), n: p.querySelectorAll('.grid button').length }; })()`);
let p = await pick();
check('r opens the picker in the channel\'s column, under the message', p.open && p.in === 'chan-stream' && p.focused, p);
check('... and asks slk for the list naming the channel message, no thread, and nothing else', last()?.type === 'emoji-list' && last().thread === '' && last().message === ids.own, last());
await sleep(300);
p = await pick();
check('... and shows the emoji', p.n > 0, p);
await shot('1440-channel-picker.png');
await key('ArrowRight');
await key('Enter');
check('Enter reacts on the channel message, with no thread', last()?.type === 'react' && last().thread === '' && last().channel === 'C1' && last().message === ids.own && last().emoji === 'eyes', last());
answer(last().id, 'refused', 'That message is no longer in the conversation, so nothing was sent.');
await sleep(300);
const noteOf = (sel) => js(`document.querySelector(${q(sel + ' .main > .note')})?.textContent || ''`);
check('a refusal shows under the channel message', (await noteOf(cid(ids.own))) === 'That message is no longer in the conversation, so nothing was sent.', await noteOf(cid(ids.own)));
await click(`${cid(ids.parent)} .react[data-emoji=eyes]`);
check('a click on a channel message\'s reaction toggles it there', last()?.type === 'react' && last().thread === '' && last().message === ids.parent && last().emoji === 'eyes', last());

// Edit in place, in the channel.
await click(`${cid(ids.own)} .body p`);
await key('E');
const ed = () => js(`(() => { const a = document.querySelector('.editor textarea'); return { on: a?.closest('article.msg')?.id || '', value: a?.value ?? null, focused: document.activeElement === a }; })()`);
let e = await ed();
check('E on the channel message asks slk with no thread, and the box opens on it', posts.some((x) => x.type === 'begin-edit' && x.thread === '' && x.message === ids.own) && e.on === `c-${ids.own}` && e.focused && e.value.startsWith('I can take'), e);
await shot('1440-channel-edit.png');
await type(' Done by four.');
await key('Enter');
check('Enter saves the edit of the channel message, with no thread', last()?.type === 'edit' && last().thread === '' && last().message === ids.own && last().text.endsWith('Done by four.'), last());
answer(last().id, 'pending');
await sleep(300);

// Delete, asking first, in the channel.
await click(`${cid(ids.link)} .body p`);
await key('D');
const ask = () => js(`(() => { const n = document.querySelector('.ask-delete'); return { on: n?.closest('article.msg')?.id || '', focus: document.activeElement?.className || '' }; })()`);
let a = await ask();
check('D asks under the channel message, in the design\'s notice, Delete focused', a.on === `c-${ids.link}` && a.focus.includes('yes'), a);
await shot('1440-channel-delete.png');
await key('Enter');
check('Enter deletes the channel message, with no thread', last()?.type === 'delete' && last().thread === '' && last().message === ids.link, last());

// A link to a workspace conversation in a channel message goes to slk.
await click(`${cid(ids.link)} a[href]`);
check('a click on a link to a workspace conversation sends open-link from the channel', last()?.type === 'open-link' && last().thread === '' && last().message === ids.link, last());

// Buttons on an app's card in the channel.
const look = (sel) => js(`(() => { const e = document.querySelector(${q(sel)}); const c = getComputedStyle(e); return { tag: e.tagName, border: c.borderTopWidth, color: c.color, cursor: c.cursor }; })()`);
const pressable = await look(`${cid(ids.card)} button.btn.press:not(.main)`);
const inert = await look(`${cid(ids.card)} span.btn`);
check('a button slk cannot press is a plain label: no edge, grey, no pointer', inert.border === '0px' && inert.cursor === 'default' && inert.color !== pressable.color, { inert, pressable });
check('... and a pressable one has the design\'s edge', pressable.tag === 'BUTTON' && pressable.border === '1px' && pressable.cursor === 'pointer', pressable);
await click(`${cid(ids.card)} button.btn.press.main`);
check('a click on the card\'s button presses it from the channel, with no thread', last()?.type === 'press' && last().thread === '' && last().message === ids.card && last().action === 'approve', last());
await sleep(200);
await shot('1440-channel-pressed.png');
const pressedId = last().id;
await click(`${cid(ids.card)} button.btn.press[data-action=hold]`);
check('a button that asks first shows its question under the card in the channel', await js(`!!document.querySelector(${q(cid(ids.card) + ' .notice.confirm')})`), null);
await shot('1440-channel-confirm.png');
await key('Escape');
answer(pressedId, 'failed', 'Slack did not take the press of Approve (invalid_action).');
await sleep(300);
check('a failed press says why under the channel card', (await noteOf(cid(ids.card))).startsWith('Slack did not take the press'), await noteOf(cid(ids.card)));
await click(`${cid(ids.card)} .body p`);
await key('b');
check('b puts the keyboard on the channel card\'s buttons', await js(`document.activeElement?.matches('${cid(ids.card).replace(/\\/g, '\\\\')} button.press')`), null);
await key('Escape');

// The same actions in the thread name the thread.
await click(`${mid(ids.reply)} .body p`);
await key('E');
await sleep(300); // slk's answer: the edit part, then the box
e = await ed();
check('E in the thread still edits there, naming the thread', posts.some((x) => x.type === 'begin-edit' && x.thread === ids.parent && x.message === ids.reply) && e.on === `m-${ids.reply}`, e);
await key('Escape');
await click(`${mid(ids.replycard)} button.btn.press.main`);
check('a press in the thread names the thread', last()?.type === 'press' && last().thread === ids.parent && last().message === ids.replycard, last());

// ---------- the channel list's click ----------
await click('.lrow[data-id="C2"]');
check('a click on a list row asks slk to open it, naming no thread', last()?.type === 'open-conversation' && last().channel === 'C2' && last().thread === '', last());

// ---------- 760: the thread in the channel's place ----------
await size(760, 900);
c = await cols();
check('760 with a thread: the list and the thread, the channel hidden', c.list > 0 && c.chan === 'none' && c.main !== 'none', c);
await js(`document.activeElement?.blur()`);
await key('l');
await key('h');
check('760: h from the thread goes to the list, the channel not showing', (await where()) === 'list', await where());
await key('l');
// P1.5: under 900 px the t3 look's Slack view shows one column, the
// keyboard's (spec 8), so the channel is a column again: l goes to it,
// and l again to the thread.
if (narrowSlack) {
  check('760: l from the list goes to the channel', (await where()) === 'channel', await where());
  await key('l');
}
check('760: l from the list goes to the thread', (await where()) === 'thread', await where());
await shot('760-thread.png');
await click(`${mid(ids.reply)} .body p`);
await shot('760-thread-selected-own.png');
await key('r');
await sleep(300);
await shot('760-picker.png');
await key('Escape');
await key('E');
await shot('760-edit.png');
await key('Escape');
await key('D');
await shot('760-delete.png');
await key('Escape');
await click(`${mid(ids.replycard)} button.btn.press[data-action=hold]`);
await shot('760-confirm.png');
await key('Escape');
await click(`${mid(ids.replycard)} button.btn.press.main`);
await sleep(200);
await shot('760-pressed.png');
await scene('nothread');
c = await cols();
// P1.5: in the t3 look's Slack view the channel alone, the keyboard's.
check('760 with no thread: the list and the channel', (narrowSlack ? c.list === 0 : c.list > 0) && c.chan !== 'none' && c.main === 'none', c);
// slk closed the thread the keys were in: the page says nothing of it.
check('... slk closing the thread the keys were in says nothing of slk moving', !(await js("/Keys held|on its own/.test(document.body.innerText)")), await keyline());
check('... and the keyboard is back in the channel', (await where()) === 'channel', await where());
await shot('760-list-channel.png');
await size(1440, 900);
await shot('1440-list-channel.png');
// The channel's line has twelve hints there, and at 1440 the last of them
// give way to the two buttons at the line's end (page.js, slk.keyline):
// the pair is read in a window with room for every hint.
await size(2400, 900);
check('with no thread, in a window with room for every hint: h and l both go to the list, and the key line names them as one pair', onePair(await keyline()), await keyline());

check('no script errors', consoleLines.filter((l) => !l.includes('Failed to load resource')).length === 0, consoleLines);
done();
// page-test: gate areas=thread
