// Editing and deleting the reader's own message: the edit box in place,
// saving, the delete question, and what each shows while Slack answers.
// Run on lib.mjs's stub and headless Chrome; every person and message is
// invented.
//
//   node tools/pagetest/edit.mjs   (tools/page-test.sh runs every check)
import { lookOf, stub, browser, check, done, sleep, esc } from './lib.mjs';

// ---------- the stub slk ----------
const state = {
  team: 'T1', channel: 'C1', ts: '1.0', chan: 'design-review', draft: '', blocked: '', open: true, self: 'U2',
  msgs: [
    ['1.0', 'U1', 'Nadia Brook', '9:41', 'AM', '<p>The new onboarding screens are in the review file. <strong>Can someone check the copy</strong> before Friday?</p>'],
    ['2.0', 'U3', 'Owen Pike', '9:58', 'AM', '<p>I can take the header copy. The second screen still says <code>signup_v2</code> in one place.</p>'],
    ['3.0', 'U2', 'Rafa Linde', '10:12', 'AM', '<p>I turned the flag on for the test group and replayed yesterday\'s run. <strong>All 14 sign-ups went through.</strong></p><div class="reacts"><span class="react" title=":tada:"><span class="emoji">🎉</span>2</span></div>'],
    ['4.0', 'U4', 'Ines Kato', '2:30', 'PM', '<p>Thank you. Then we can turn it on for everyone on Monday. Any objection?</p><div class="reacts"><span class="react mine" title=":white_check_mark:"><span class="emoji">✅</span>1<span class="you">you</span></span></div>'],
    ['5.0', 'U3', 'Owen Pike', '2:41', 'PM', '<p>None from me. I\'ll write the rollout note.</p>'],
    ['6.0', 'U2', 'Rafa Linde', '2:50', 'PM', '<p>Great. I will draft the note for the channel.</p>'],
    ['6.5', 'U2', 'Rafa Linde', '2:51', 'PM', '<p>And ping the support team.</p>'],
  ],
  outcomes: [], // [id, state, reason]
  edit: ['', '', ''], // the edit part: [id, message ts, text]
  gone: false,
};
const versions = {};
const gets = {}; // part -> count
const posts = [];
let answer = { status: 202, body: '', delay: 0 };

function msgHTML([ts, uid, who, t, ap, body], cont) {
  const pending = ts.startsWith('local:');
  const cls = ['msg', cont && 'cont', uid === state.self && 'own', pending && 'pending'].filter(Boolean).join(' ');
  const when = pending ? '<span class="time sending">Sending</span>' : `<time class="time" title="Today at ${t} ${ap}">${t}${cont ? '' : `<span class="ampm">${ap}</span>`}</time>`;
  return `<article class="${cls}" id="m-${esc(ts)}">${when}<div class="main">${cont ? '' : `<div class="who"><span class="name">${esc(who)}</span></div>`}<div class="body">${body}</div></div></article>`;
}
const parts = {
  head() {
    if (!state.open) return '<div class="head-in" data-title="slk"><span class="chan">slk</span></div>';
    const n = state.msgs.length - 1;
    return `<div class="head-in" data-title="Thread in #${esc(state.chan)}"><span class="where">#${esc(state.chan)}</span><span class="chan">Thread from ${esc(state.msgs[0][2])}</span><span class="count">${n === 1 ? '1 reply' : `${n} replies`}</span></div>`;
  },
  thread() {
    if (!state.open) return '<div class="msgs" data-team="" data-thread=""><p class="empty">No thread is open in slk. Open one and it shows here.</p></div>';
    return `<div class="msgs" data-team="${state.team}" data-thread="${esc(state.channel + '/' + state.ts)}"><div class="day" id="d-1.0">Today</div>` + state.msgs.map((m, i) => msgHTML(m, i > 1 && state.msgs[i - 1][1] === m[1])).join('') + '</div>';
  },
  box() {
    if (!state.open) return '<div data-thread=""></div>';
    return `<div data-team="${state.team}" data-thread="${esc(state.channel + '/' + state.ts)}" data-draft="${esc(state.draft)}" data-blocked="${esc(state.blocked)}" data-also="Also send to #${esc(state.chan)}"></div>`;
  },
  edit() {
    return `<div data-id="${esc(state.edit[0])}" data-message="${esc(state.edit[1])}">${esc(state.edit[2])}</div>`;
  },
  gone() {
    return state.gone ? '<div><p class="empty gone"><strong>This thread was deleted.</strong> Its first message was deleted, which deletes the whole thread. Open another thread in slk and it shows here.</p></div>' : '<div></div>';
  },
  outcomes() {
    return '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>';
  },
};
// push moves the named parts' versions and tells every page.
function push(...names) {
  slk.push(...names);
}
const served = ['head', 'thread', 'box', 'outcomes', 'edit', 'gone'];

const slk = await stub({
  answersMovers: true, // each begin-edit and save, with the edit it changes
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
const click = (sel) => tab.click(sel);
const sel = () => js(`(() => { const s = [...document.querySelectorAll('.msg.sel')]; return { ids: s.map((e) => e.id), act: s.map((e) => e.classList.contains('act')), bar: s.map((e) => [...e.querySelectorAll(':scope > .acts button')].map((b) => b.dataset.action)) }; })()`);
// A hint as text: its key caps run together ("jk Move").
const keyline = () => js(`[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))`);
const boxState = () => js('({ value: box.value, focused: document.activeElement === box, start: box.selectionStart, end: box.selectionEnd, note: document.getElementById("box-note").textContent, readOnly: box.readOnly, hidden: compose.hidden, shell: document.getElementById("box-shell").className })');
async function settle() { await sleep(250); }
// size sets the viewport, then has the browser draw a frame, which is
// when it tells the page of the new size.


await size(760, 900);
await cdp('Page.navigate', { url: pageURL });
await sleep(1000);

// ---------- edit and delete of your own message ----------
// The stub plays slk: each test reads the action the page posted, then
// sets the parts slk would set and pushes them.
await size(760, 900);
await cdp('Page.navigate', { url: pageURL });
await sleep(1000);

const q = (s) => JSON.stringify(s);
const ed = () => js(`(() => { const a = document.querySelector('.editor textarea'); const m = a?.closest('article.msg'); return { open: !!a, on: m?.id || '', value: a?.value ?? null, focused: document.activeElement === a, start: a?.selectionStart, end: a?.selectionEnd, readOnly: a?.readOnly, tag: m?.querySelector('.tag.editing')?.textContent || '', bodyShown: m ? getComputedStyle(m.querySelector('.main > .body')).display !== 'none' : null }; })()`);
const confirmState = () => js(`(() => { const c = document.querySelector('.ask-delete'); return { open: !!c, on: c?.closest('article.msg')?.id || '', focus: document.activeElement?.className.replace('btn main ', '').replace('btn ', '') || document.activeElement?.tagName, text: c?.querySelector('.txt')?.textContent || '' }; })()`);
const noteOf = (ts) => js(`document.querySelector('#m-${ts.replace('.', '\\\\.')} .main > .note')?.textContent || ''`);
const tagOf = (ts) => js(`[...document.querySelectorAll('#m-${ts.replace('.', '\\\\.')} .tag')].map((t) => getComputedStyle(t).textTransform === 'uppercase' ? t.textContent.toUpperCase() : t.textContent).join(' ')`);
const bodyText = (ts) => js(`document.querySelector('#m-${ts.replace('.', '\\\\.')} .main > .body')?.textContent || ''`);
const lastPost = () => posts.at(-1)?.body;
// As slk does, a done outcome comes in the same change as the parts it
// changed (the edit part, for a begin-edit or a save).
const settleAction = (id, st, why = '', ...parts) => { state.outcomes.push([id, st, why]); push('outcomes', ...parts); };
const clickBar = async (ts, action) => {
  const r = await js(`(() => { const r = document.querySelector('#m-${ts.replace('.', '\\\\.')} .body').getBoundingClientRect(); return [r.left + 20, r.top + 5]; })()`);
  await mouse(r[0], r[1], false);
  await settle();
  await click(`#m-${ts.replace('.', '\\.')} > .acts button[data-action=${action}]`);
  await settle();
};

// Text typed in the reply box stays through everything below.
await key('i');
await type('half a reply');
await key('Escape');

// ---------- the buttons: only your own messages have Edit and Delete ----------
await click('#m-3\\.0 .body p');
await mouse(5, 5, false);
await settle();
let s = await sel();
check('your own message: Reply, Edit, Delete in its bar', q(s.bar[0]) === q(['react', 'reply', 'edit', 'delete', 'copy', 'more']), s);
// The t3 look's line has room for one more hint at 760.
// Beside the pinned sidebar (the t3 look, lib.mjs's stub serving a day
// of pinned threads) the line is the sidebar's width narrower: it shows
// the first hints that fit, at least through D Delete.
const ownLine = ['jk Move', 'r React', 'i Reply', 'M More', 'E Edit', 'D Delete', 'U Mark unread', 'Y Copy link', 'K Profile'];
const ownGot = await keyline();
const besideSidebar = (await js("document.getElementById('pinned').offsetWidth")) > 0;
check('... and E Edit, D Delete in the key line', besideSidebar ? ownGot.length >= 6 && q(ownGot) === q(ownLine.slice(0, ownGot.length)) : q(ownGot) === q(ownLine.slice(0, { slk: 8, t3: 9 }[(await lookOf(tab)).look])), ownGot);
await shot('760-own-selected.png');
// On a button of the reply box the box has the keys (page.js): D, E, r,
// U, j and k are not the selected message's there, though it is his own
// and the line above offered them.
await key('i');
await key('Tab');
const onEmoji = () => js(`document.activeElement?.matches('#box-shell .tool[data-list="emoji"]')`);
const nb = posts.length;
const live = [];
for (const k of ['D', 'y', 'E', 'r', 'U', 'j', 'k']) {
  await key(k);
  await settle();
  const now = { key: k, ask: (await confirmState()).open, edit: (await ed()).open, sel: (await sel()).ids[0], on: await onEmoji(), layers: await js('slk.layers.filter((l) => l.open()).map((l) => l.name)') };
  if (now.ask || now.edit || now.sel !== 'm-3.0' || !now.on || now.layers.length) live.push(now);
}
check('on a button of the reply box, over a selected message of his own, D then y, E, r, U, j and k do nothing to it and post nothing', (await onEmoji()) && posts.length === nb && !live.length, { live, posts: posts.slice(nb).map((x) => x.body.type) });
await key('Escape');
await key('j');
s = await sel();
check('someone else\'s message: Reply only', s.ids[0] === 'm-4.0' && q(s.bar[0]) === q(['react', 'reply', 'copy', 'more']), s);
const before = posts.length;
await key('E');
await key('D');
await settle();
check('E and D on someone else\'s message send nothing and ask nothing', posts.length === before && !(await confirmState()).open && !(await ed()).open, { posts: posts.slice(before), c: await confirmState() });

// ---------- edit ----------
await key('k');
await key('E');
await settle();
let p = lastPost();
check('E posts a begin-edit naming the message', p?.type === 'begin-edit' && p.message === '3.0' && p.thread === '1.0' && p.team === 'T1' && p.channel === 'C1', p);
check('no box until slk serves the text', !(await ed()).open, await ed());
const source = "I turned the flag on for the test group and replayed yesterday's run. *All 14 sign-ups went through.*";
state.edit = [p.id, '3.0', source];
settleAction(p.id, 'done', '', 'edit');
await settle();
let e = await ed();
check('the box opens on the message with slk\'s text, the cursor at its end', e.open && e.on === 'm-3.0' && e.value === source && e.focused && e.start === source.length && !e.bodyShown, e);
check('an amber EDITING tag beside the name', (await tagOf('3.0')) === 'EDITING', await tagOf('3.0'));
check('editing: the key line offers Save, New line, Cancel', q(await keyline()) === q(['↵ Save', 'Shift+↵ New line', 'Esc Cancel']), await keyline());
await shot('760-edit.png');
// Save and Cancel are in the edit, which has the keys (page.js): on
// either, D, E, r, U, j and k are not the message's under the edit (D
// and then y deleted it), and the line names what Enter, Tab and Esc do
// there.
await key('Tab');
const onRow = () => js(`document.activeElement?.closest('.editor-btns') ? document.activeElement.textContent.trim().split(' ')[0] : ''`);
const saveLine = await keyline();
const ne = posts.length;
const acted = [];
for (const k of ['D', 'y', 'E', 'r', 'U', 'j', 'k']) {
  await key(k);
  await settle();
  const now = { key: k, ask: (await confirmState()).open, edit: (await ed()).on, sel: (await sel()).ids[0], on: await onRow(), layers: await js('slk.layers.filter((l) => l.open()).map((l) => l.name)') };
  if (now.ask || now.edit !== 'm-3.0' || now.sel !== 'm-3.0' || now.on !== 'Save' || now.layers.length) acted.push(now);
}
check('on Save of the edit, D then y, E, r, U, j and k do nothing to the message being edited and post nothing', posts.length === ne && !acted.length, { acted, posts: posts.slice(ne).map((x) => x.body.type) });
check('... and the key line names what Enter, Tab and Esc do there', q(saveLine) === q(['↵ Save', 'Tab Next button', 'Esc Cancel']), saveLine);
await key('Tab');
check('on its Cancel, where Enter and Esc both cancel, the line says Cancel once, Esc last', (await onRow()) === 'Cancel' && q(await keyline()) === q(['Tab Leave the edit', '↵Esc Cancel']), { on: await onRow(), line: await keyline() });
await key('Tab', { shift: true });
await key('Tab', { shift: true });
e = await ed();
check('Shift+Tab from the row is back in the text, which is as it was', e.focused && e.value === source && e.start === source.length, e);

// The box keeps its text and caret across a swap of every part.
await type(' Nice.');
await js(`document.querySelector('.editor textarea').setSelectionRange(4, 9)`);
state.msgs.push(['7.0', 'U4', 'Ines Kato', '2:55', 'PM', '<p>Thanks both.</p>']);
state.msgs[2][5] = state.msgs[2][5] + '<div class="reacts"><span class="react" title=":eyes:"><span class="emoji">👀</span>1</span></div>';
push('thread', 'head', 'box', 'outcomes', 'edit');
await settle();
e = await ed();
check('a swap of every part keeps the box, its text, caret and cursor', e.open && e.value === source + ' Nice.' && e.focused && e.start === 4 && e.end === 9, e);
await js(`(() => { const a = document.querySelector('.editor textarea'); a.setSelectionRange(a.value.length, a.value.length); })()`);
await key('Enter', { shift: true });
await type('Second line.');
e = await ed();
check('Shift+Enter starts a new line', e.value === `${source} Nice.\nSecond line.`, e);
// The window narrower: the text wraps to more lines, and the box is the
// height the text needs at its width (measured on a twin with no most
// height), as it is when he types.
const edBox = () => js(`(() => { const a = document.querySelector('.editor textarea'); const twin = a.cloneNode(); twin.style.cssText = 'position:absolute;visibility:hidden;height:auto;max-height:none;width:' + a.offsetWidth + 'px';
  a.after(twin); twin.value = a.value; const text = twin.scrollHeight + twin.offsetHeight - twin.clientHeight; twin.remove(); return { h: a.offsetHeight, text, w: a.offsetWidth }; })()`);
const edWide = await edBox();
await size(520, 900);
await settle();
const edThin = await edBox();
await size(760, 900);
await settle();
const edBack = await edBox();
check('the window narrower with an edit open: its text wraps to more lines and the box is the height the text needs; wide again, the box is as it was',
  edWide.h === edWide.text && edThin.w < edWide.w && edThin.text > edWide.text && edThin.h === edThin.text && edBack.h === edWide.h && edBack.w === edWide.w, { edWide, edThin, edBack });
await tab.endHold();
e = await ed();
check('... and the edit keeps its text and the cursor', e.open && e.value === `${source} Nice.\nSecond line.` && e.focused, e);

// A moment with no thread (a reconnect) keeps the edit; the same thread back shows it again.
state.open = false;
push('head', 'thread', 'box');
await settle();
check('no thread for a moment: no box drawn', !(await ed()).open, await ed());
state.open = true;
push('head', 'thread', 'box');
await settle();
e = await ed();
check('... and the same thread back: the box again with its text, the cursor not taken back (slk took it away), and a note says how to take it', e.open && e.on === 'm-3.0' && e.value === `${source} Nice.\nSecond line.` && !e.focused && (await noteOf('3.0')) === 'slk drew the edit again. Press E to go on editing.', { e, note: await noteOf('3.0') });
// slk took the box away under his keys: they are held until he goes on.
check('... and the keys are held', await tab.endHold(), null);
await click('#m-3\\.0 .time');
await key('E');
await settle();
e = await ed();
check('... E on its message puts the cursor back in the box, and the note goes', e.focused && (await noteOf('3.0')) === '', { e, note: await noteOf('3.0') });

// One edit at a time: E on another of your messages says so under it.
await tab.asReader(`document.querySelector('.editor textarea').blur()`);
await click('#m-6\\.0 .body p');
await mouse(5, 5, false);
await settle();
s = await sel();
check('while one edit is open, another own message keeps its Edit', s.ids[0] === 'm-6.0' && q(s.bar[0]) === q(['react', 'reply', 'edit', 'delete', 'copy', 'more']), s);
const n0 = posts.length;
await key('E');
await settle();
check('... and E there starts nothing, and says why under that message', posts.length === n0 && (await ed()).on === 'm-3.0' && (await noteOf('6.0')) === 'You are editing another message. Save or cancel that edit first.', { e: await ed(), note: await noteOf('6.0') });
await click('#m-3\\.0 .time');
await key('E');
await settle();
check('E on the message being edited puts the cursor back in its box', (await ed()).focused && posts.length === n0, await ed());
// ... and on a third: each message E was pressed on says so, and all of
// them stop saying it when the edit ends (below).
await tab.asReader(`document.querySelector('.editor textarea').blur()`);
await click('#m-6\\.5 .body p');
await key('E');
await settle();
check('E on a third own message says the same under it, the first still saying it', posts.length === n0 && (await noteOf('6.5')) === 'You are editing another message. Save or cancel that edit first.' && (await noteOf('6.0')) === (await noteOf('6.5')), { a: await noteOf('6.0'), b: await noteOf('6.5') });
await click('#m-3\\.0 .time');
await key('E');
await settle();

// Save: Enter posts the text; the box waits; taken, it closes and the message says Saving.
await key('Enter');
await settle();
p = lastPost();
check('Enter posts the edit with the typed text', p?.type === 'edit' && p.message === '3.0' && p.text === `${source} Nice.\nSecond line.`, p);
check('until slk answers, the box keeps the text and takes no typing', (await ed()).readOnly && (await ed()).open, await ed());
settleAction(p.id, 'pending');
await settle();
check('taken: the box closes, the message is back with Saving beside the name', !(await ed()).open && (await tagOf('3.0')) === 'SAVING' && (await bodyText('3.0')).startsWith('I turned'), { e: await ed(), t: await tagOf('3.0') });
check('... and what E said under the other messages goes with the edit, under each of them', (await noteOf('6.0')) === '' && (await noteOf('6.5')) === '', { a: await noteOf('6.0'), b: await noteOf('6.5') });
await click('#m-3\\.0 .time');
await mouse(5, 5, false);
await settle();
check('... and has neither Edit nor Delete while it saves', (await sel()).ids[0] === 'm-3.0' && q((await sel()).bar[0]) === q(['react', 'reply', 'copy', 'more']), await sel());
await shot('760-saving.png');
state.msgs[2][5] = "<p>I turned the flag on for the test group and replayed yesterday's run. <strong>All 14 sign-ups went through.</strong> Nice.<br>Second line. <span class=\"edited\">(edited)</span></p>";
state.outcomes.at(-1)[1] = 'done';
push('thread', 'outcomes');
await settle();
check('Slack\'s echo: the new text, and Saving goes', (await tagOf('3.0')) === '' && (await bodyText('3.0')).includes('Second line.'), { t: await tagOf('3.0'), b: await bodyText('3.0') });

// A save slk took whose outcome slk let go of before the page heard how
// it ended (slk keeps only its last outcomes): Saving goes.
await click('#m-3\\.0 .body p');
await key('E');
await settle();
p = lastPost();
state.edit = [p.id, '3.0', 'old text'];
settleAction(p.id, 'done', '', 'edit');
await settle();
await js(`(() => { const a = document.querySelector('.editor textarea'); a.value = 'a text whose outcome goes'; a.dispatchEvent(new Event('input')); })()`);
await key('Enter');
await settle();
p = lastPost();
settleAction(p.id, 'pending');
await settle();
check('(control) the save is taken: Saving', (await tagOf('3.0')) === 'SAVING', await tagOf('3.0'));
state.outcomes = state.outcomes.filter(([id]) => id !== p.id);
push('outcomes');
await settle();
check('its outcome pushed out of slk\'s last outcomes: Saving goes', (await tagOf('3.0')) === '', await tagOf('3.0'));

// Refused: the box stays with the text, the reason under the message.
await click('#m-3\\.0 .body p');
await key('E');
await settle();
p = lastPost();
state.edit = [p.id, '3.0', 'old text'];
settleAction(p.id, 'done', '', 'edit');
await settle();
await js(`(() => { const a = document.querySelector('.editor textarea'); a.value = 'a text slk refuses'; a.dispatchEvent(new Event('input')); })()`);
await key('Enter');
await settle();
p = lastPost();
settleAction(p.id, 'refused', 'slk is uploading a file. Save again when it finishes.');
await settle();
e = await ed();
check('a refused save keeps the box and its text, and takes typing again', e.open && e.value === 'a text slk refuses' && !e.readOnly && e.focused, e);
check('... and says why under the message', (await noteOf('3.0')) === 'slk is uploading a file. Save again when it finishes.', await noteOf('3.0'));
await shot('760-edit-refused.png');

// Failed after slk took it: the box comes back with the text typed.
await js(`(() => { const a = document.querySelector('.editor textarea'); a.value = 'a better text'; a.dispatchEvent(new Event('input')); })()`);
await key('Enter');
await settle();
p = lastPost();
check('a new save clears the old note', (await noteOf('3.0')) === '', await noteOf('3.0'));
settleAction(p.id, 'pending');
await settle();
check('pending: the box is closed', !(await ed()).open, await ed());
state.outcomes.at(-1)[1] = 'failed';
state.outcomes.at(-1)[2] = 'Slack did not take the edit (edit_window_closed).';
push('outcomes');
await settle();
e = await ed();
check('failed: the box is back with the text typed, the reason under it', e.open && e.value === 'a better text' && (await noteOf('3.0')) === 'Slack did not take the edit (edit_window_closed).' && (await tagOf('3.0')) === 'EDITING', { e, n: await noteOf('3.0') });

// Esc cancels; saving the text unchanged sends nothing.
await key('Escape');
check('Esc cancels the edit and leaves the message as it was', !(await ed()).open && (await bodyText('3.0')).includes('Second line.'), await ed());
await key('E');
await settle();
p = lastPost();
// The text slk serves names an emoji; the box opens holding the emoji
// itself (richview.js, arrives), and that is the text a save is compared
// with: untouched, it is unchanged.
state.edit = [p.id, '3.0', 'unchanged :tada:'];
settleAction(p.id, 'done', '', 'edit');
await settle();
const opened = await ed();
const n1 = posts.length;
await key('Enter');
await settle();
check('a message with an emoji\'s name opens with the emoji, and Enter on it untouched closes the box and sends nothing', opened.open && opened.value === 'unchanged 🎉' && !(await ed()).open && posts.length === n1, { opened, e: await ed(), p: posts.slice(n1) });

// Saved with no text: the page asks whether to delete the message, as
// Slack does, with the question D asks; Keep goes back to the edit.
await key('E');
await settle();
p = lastPost();
state.edit = [p.id, '3.0', 'unchanged'];
settleAction(p.id, 'done', '', 'edit');
await settle();
await js(`(() => { const a = document.querySelector('.editor textarea'); a.value = '  '; a.dispatchEvent(new Event('input')); })()`);
const nEmpty = posts.length;
await key('Enter');
await settle();
let asked = await confirmState();
check('Enter on an edit with no text asks whether to delete the message, under it, and posts nothing', asked.open && asked.on === 'm-3.0' && asked.focus === 'yes' && posts.length === nEmpty && (await ed()).open && q(await keyline()) === q(['↵ Delete', 'Esc Keep']), { asked, e: await ed(), posts: posts.slice(nEmpty), line: await keyline() });
// While it asks, the edit's own Save and Cancel are out of the block:
// Delete and Keep are its only buttons, and ↵ and Esc theirs alone.
const editRow = () => js(`!!document.querySelector('.editor-btns').getClientRects().length`);
const capped = () => js(`[...document.getElementById('m-3.0').querySelectorAll('button')].filter((b) => b.getClientRects().length && b.querySelector('kbd')).map((b) => b.textContent.trim().replace(/\\s+/g, ' '))`);
check('... and while it asks, the edit\'s Save and Cancel row is hidden: Delete and Keep are the only buttons with a key', !(await editRow()) && q(await capped()) === q(['Delete ↵', 'Keep Esc']), { row: await editRow(), capped: await capped() });
await shot('760-edit-empty-asks.png');
await key('Escape');
await settle();
e = await ed();
check('Keep goes back to the edit: its box has the cursor, its text as it was', !(await confirmState()).open && e.open && e.on === 'm-3.0' && e.focused && e.value === '  ' && posts.length === nEmpty, { e, c: await confirmState() });
check('... and the edit\'s Save and Cancel row is back', await editRow(), await capped());
await key('Enter');
await settle();
await key('Enter');
await settle();
p = lastPost();
check('Delete there sends the delete and ends the edit', p?.type === 'delete' && p.message === '3.0' && posts.length === nEmpty + 1 && !(await ed()).open && (await tagOf('3.0')) === 'DELETING', { p, e: await ed(), t: await tagOf('3.0') });
settleAction(p.id, 'refused', 'Slack did not delete the message.');
await settle();
await key('k');
check('... and his keys stay on the messages: the next one moves the selection', !(await js('slk.holding()')) && (await sel()).ids[0] === 'm-2.0', await sel());

// A message in a run (no name line) gets the tag on a line of its own.
await click('#m-6\\.5 .body p');
await key('E');
await settle();
p = lastPost();
state.edit = [p.id, '6.5', 'And ping the support team.'];
settleAction(p.id, 'done', '', 'edit');
await settle();
check('a run\'s later message: EDITING on a line of its own', (await tagOf('6.5')) === 'EDITING' && (await ed()).on === 'm-6.5', await tagOf('6.5'));
await shot('760-edit-run.png');
await key('Tab');
const escFrom = await onRow();
await key('Escape');
check('Esc on Save cancels the edit, as in its text, and its message stays selected in the thread', escFrom === 'Save' && !(await ed()).open && (await sel()).ids[0] === 'm-6.5', { escFrom, e: await ed(), s: await sel() });
check('... which leaves with the edit', await js(`!document.querySelector('#m-6\\\\.5 .who')`), null);

// The bar's Edit button does what E does.
await clickBar('6.0', 'edit');
p = lastPost();
check('the bar\'s Edit posts a begin-edit for its message', p?.type === 'begin-edit' && p.message === '6.0', p);
state.edit = [p.id, '6.0', 'Great. I will draft the note for the channel.'];
settleAction(p.id, 'done', '', 'edit');
await settle();
check('... and opens the box there', (await ed()).on === 'm-6.0' && (await ed()).focused, await ed());
await click('.editor .cancel');
await settle();
check('the Cancel button closes it', !(await ed()).open, await ed());

// A begin-edit slk refuses opens nothing and says why.
await click('#m-6\\.0 .body p');
await key('E');
await settle();
p = lastPost();
settleAction(p.id, 'refused', 'slk is editing this message. Finish or cancel the edit there first.');
await settle();
check('a refused begin opens no box and says why', !(await ed()).open && (await noteOf('6.0')).startsWith('slk is editing this message'), await noteOf('6.0'));
check('... and, slk\'s place as it was, holds nothing', !(await js('slk.holding()')), null);

// ---------- delete ----------
await click('#m-6\\.0 .body p');
const n2 = posts.length;
await key('D');
await settle();
let c = await confirmState();
check('D asks in place under the message, with Delete focused, as slk highlights it', c.open && c.on === 'm-6.0' && c.focus === 'yes' && c.text === 'Delete this message? It goes away for everyone and cannot be brought back.', c);
check('asking: the key line offers Delete and Keep', q(await keyline()) === q(['↵ Delete', 'Esc Keep']), await keyline());
// With the cursor on Keep, Enter and Esc both keep: the line says it once.
await key('Tab');
check('... and with the cursor on Keep, where Enter and Esc both keep, it says Keep once, Esc last', q(await keyline()) === q(['y Delete', '↵Esc Keep']), await keyline());
await key('Tab', { shift: true });
check('asking sends nothing', posts.length === n2, posts.slice(n2));
check('D asks before the note of an earlier refusal', (await noteOf('6.0')) === '', await noteOf('6.0'));
await shot('760-delete.png');
state.msgs.push(['8.0', 'U3', 'Owen Pike', '3:01', 'PM', '<p>One more.</p>']);
push('thread', 'head');
await settle();
c = await confirmState();
check('the question and its focus survive a swap of the messages', c.open && c.focus === 'yes', c);
await key('Escape');
check('Esc keeps the message and sends nothing', !(await confirmState()).open && posts.length === n2, await confirmState());
await key('D');
await key('j');
await settle();
check('any other key keeps it too, as in slk\'s prompt, and does nothing else', !(await confirmState()).open && posts.length === n2 && (await sel()).ids[0] === 'm-6.0', { c: await confirmState(), s: await sel() });
await key('D');
await key('Tab');
await key('Enter');
await settle();
check('Tab to Keep, then Enter keeps', !(await confirmState()).open && posts.length === n2, await confirmState());
await key('D');
await key('n');
check('n keeps', !(await confirmState()).open && posts.length === n2, await confirmState());

// Refused: nothing goes, and the page says why.
await key('D');
await key('Enter');
await settle();
p = lastPost();
check('Enter deletes: a delete naming the message', p?.type === 'delete' && p.message === '6.0' && p.thread === '1.0', p);
check('... the message says Deleting', (await tagOf('6.0')) === 'DELETING', await tagOf('6.0'));
await shot('760-deleting.png');
settleAction(p.id, 'refused', 'slk is editing this message. Finish or cancel the edit there first.');
await settle();
check('refused: Deleting goes and the reason shows under the message', (await tagOf('6.0')) === '' && (await noteOf('6.0')).startsWith('slk is editing'), { t: await tagOf('6.0'), n: await noteOf('6.0') });

// Through the bar's buttons: Delete asks, the Delete button deletes.
await clickBar('6.5', 'delete');
check('the bar\'s Delete asks under its message', (await confirmState()).on === 'm-6.5', await confirmState());
await click('.ask-delete .yes');
await settle();
p = lastPost();
check('the Delete button sends the delete', p?.type === 'delete' && p.message === '6.5', p);
settleAction(p.id, 'pending');
await settle();
check('pending: still Deleting', (await tagOf('6.5')) === 'DELETING', await tagOf('6.5'));
state.msgs = state.msgs.filter((m) => m[0] !== '6.5');
state.outcomes.at(-1)[1] = 'done';
push('thread', 'head', 'outcomes');
await settle();
check('Slack\'s echo takes the message away', await js(`!document.getElementById('m-6.5')`), null);
await clickBar('6.0', 'delete');
await click('.ask-delete .no');
await settle();
check('the Keep button keeps it', !(await confirmState()).open && (await js(`!!document.getElementById('m-6.0')`)), await confirmState());

// Writing in the reply box while a question waits types there.
await click('#m-6\\.0 .body p');
await key('D');
await key('i');
check('i, as any other key, keeps the message', !(await confirmState()).open, await confirmState());

const b = await boxState();
check('the reply box kept its text through every edit and delete', b.value === 'half a reply', b);

// ---------- the thread deleted with its first message ----------
await key('Escape');
await js('document.activeElement.blur()');
state.open = false;
state.gone = true;
push('head', 'thread', 'box', 'gone');
await settle();
const goneText = () => js(`[...document.querySelectorAll('#thread .empty')].filter((e) => !e.hidden).map((e) => e.textContent).join('|')`);
check('a thread deleted with its first message says so, in place of "No thread is open"', (await goneText()) === 'This thread was deleted. Its first message was deleted, which deletes the whole thread. Open another thread in slk and it shows here.', await goneText());
await shot('760-gone.png');
state.gone = false;
push('gone');
await settle();
check('when slk says it is not, the page says no thread is open', (await goneText()).startsWith('No thread is open'), await goneText());
state.open = true;
state.gone = false;
push('head', 'thread', 'box', 'gone');
await settle();

// ---------- 1440 ----------
await size(1440, 900);
await click('#m-3\\.0 .body p');
await mouse(5, 5, false);
await settle();
await shot('1440-own-selected.png');
await key('E');
await settle();
p = lastPost();
state.edit = [p.id, '3.0', source];
settleAction(p.id, 'done', '', 'edit');
await settle();
await shot('1440-edit.png');
await key('Escape');
await key('D');
await settle();
await shot('1440-delete.png');
await key('Escape');
state.open = false;
state.gone = true;
push('head', 'thread', 'box', 'gone');
await settle();
await shot('1440-gone.png');

const errors = consoleLines.filter((l) => !/404 \(Not Found\)/.test(l));
check('no script errors', errors.length === 0, consoleLines);
done();
