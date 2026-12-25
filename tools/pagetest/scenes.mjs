// Checks across the whole page, on scenes internal/gui rendered from
// invented content (fixture/scenes: a thread, no thread, an empty
// conversation, a notice, a deleted thread, a read-only conversation,
// hostile strings): both widths, the key line, the edit box and the
// channel box across unrelated changes, a reconnect, keys in the list,
// a click across a change, the selected message's bar, the box growing
// and shrinking, and memory over many changes. Every action POST is
// recorded and goes nowhere.
//
//   node tools/pagetest/scenes.mjs   (tools/page-test.sh runs every check)
//   ONLY=keyline,edit node tools/pagetest/scenes.mjs   (only those sections)
import fs from 'node:fs';
import path from 'node:path';
import { stub, browser, check, done, sleep, esc, fixture } from './lib.mjs';

const FIX = fixture('scenes');
const ids = Object.fromEntries(fs.readFileSync(path.join(FIX, 'ids.txt'), 'utf8').trim().split('\n').map((l) => l.split(' ')));
// ---------- the stub slk ----------
const state = { scene: 'thread', outcomes: [], edit: '', emojiGen: 0, over: {} };
const EMOJI = { used: 2, emoji: [['thumbsup', '👍'], ['eyes', '👀'], ['tada', '🎉'], ['white_check_mark', '✅'], ['rocket', '🚀'], ['bike', '🚲'], ['wrench', '🔧'], ['receipt', '🧾'], ['clock3', '🕒'], ['sparkles', '✨'], ['fire', '🔥'], ['heart', '❤️']].map(([name, g]) => ({ name, react: name, html: g })) };
const part = (name) => {
  if (name in state.over) return state.over[name];
  if (name === 'outcomes') return '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>';
  if (name === 'edit') return state.edit;
  if (name === 'emoji') return state.emojiGen ? `<i data-gen="${state.emojiGen}"></i>` : '';
  const f = path.join(FIX, state.scene, `${name}.html`);
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
};
const versions = {};
const posts = [];
let autoAnswer = true;
function push(...names) {
  slk.push(...names);
}
const ALL = ['head', 'thread', 'box', 'outcomes', 'links', 'list', 'channel-head', 'channel', 'channel-box', 'gone', 'edit', 'emoji'];
const served = [...ALL];
const slk = await stub({
  part,
  versions, parts: served,
  answersMovers: () => !autoAnswer, // with autoAnswer off, the check answers each itself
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
    if (!autoAnswer) return;
    if (b.type === 'emoji-list') { state.emojiGen++; state.outcomes.push([b.id, 'done']); push('emoji', 'outcomes'); }
    if (b.type === 'begin-edit') {
      state.edit = `<div data-id="${esc(b.id)}" data-message="${esc(b.message)}">I can look at the export after lunch. Ping me if it fails again before then.</div>`;
      state.outcomes.push([b.id, 'done']);
      push('edit', 'outcomes');
    }
  },
});
const pageURL = slk.url;

// ---------- headless Chrome over the DevTools protocol ----------
const tab = await browser({ width: 1440, height: 900 });
const { cdp, js, type, shot, size, consoleLines } = tab;
async function settle() { await sleep(200); }
async function key(k, o) { await tab.key(k, o); await settle(); }
async function click(selector) { await tab.click(selector, { scroll: true }); await settle(); }
const by = (prefix, ts) => `[id="${prefix}-${ts}"]`;
const keyline = () => js(`[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))`);
const where = () => js(`document.getElementById('frame').classList.contains('list-keys') ? 'list' : slk.col.id`);
function answer(id, st, why = '') { state.outcomes.push([id, st, why]); push('outcomes'); }
// A scene is slk changing the page under the reader, which holds his keys
// when it moved slk's place: he goes on, unless keep (the check looks at
// the hold).
async function scene(name, keep = false) { state.scene = name; state.over = {}; push(...ALL); await sleep(400); if (!keep) await tab.endHold(); }
// A reload after slk moved opens held (page.js keeps the counter of his
// last choice for the tab): he goes on.
async function reload() { posts.length = 0; state.outcomes = []; state.edit = ''; await tab.open(pageURL); await tab.seen(); await tab.endHold(); }

await size(1440, 900);
await tab.open(pageURL);
await tab.seen();

const which = (process.env.ONLY || '').split(',').filter(Boolean);
const run = (n) => !which.length || which.includes(n);

// ---------- 1. shots at both widths ----------
if (run('shots')) {
  await shot('1440-thread.png');
  await scene('nothread');
  await shot('1440-nothread.png');
  await scene('empty');
  await shot('1440-empty.png');
  await scene('notice');
  await shot('1440-notice.png');
  await scene('gone');
  await shot('1440-gone.png');
  await scene('blocked');
  await shot('1440-blocked.png');
  await size(760, 900);
  for (const s of ['thread', 'nothread', 'empty', 'notice', 'gone', 'blocked']) {
    await scene(s);
    await shot(`760-${s}.png`);
  }
  await scene('thread');
  // A long header at 760: does the thread's header fit?
  const head = await js(`(() => { const h = document.querySelector('#head .head-in'); const c = h.querySelector('.chan'); const w = h.querySelector('.where'); return { headW: h.clientWidth, headScroll: h.scrollWidth, chanW: c?.getBoundingClientRect().width, whereW: w?.getBoundingClientRect().width }; })()`);
  check('760: the thread header fits its column (no overflow) and the title shows', head.headScroll <= head.headW + 1 && head.chanW > 40, head);
  // A channel name too long for the line: it shrinks with an ellipsis,
  // and the title stays whole.
  for (const w of [760, 1440]) {
    await size(w, 900);
    state.over.head = '<div class="head-in" data-title="Thread in #field-operations-dockside-kiosk-rollout-and-incident-followups"><span class="where">#field-operations-dockside-kiosk-rollout-and-incident-followups</span><span class="chan">Thread from Person Alpha</span><span class="count">7 replies</span></div>';
    push('head');
    await settle();
    const fit = await js(`(() => { const h = document.querySelector('#head .head-in'); const c = h.querySelector('.chan'); const w = h.querySelector('.where'); return { head: [h.scrollWidth, h.clientWidth], title: [c.scrollWidth, c.clientWidth], where: [w.scrollWidth, w.clientWidth], shown: getComputedStyle(w).display !== 'none', ellipsis: getComputedStyle(w).textOverflow }; })()`);
    // At 1440 the thread sits beside the channel and its header names no
    // channel.
    // P1.5: at 760 the t3 look's Slack view gives the thread the window's
    // one column, where the name fits whole.
    const whole = w === 760 && await js("document.documentElement.dataset.look === 't3' && frameEl.dataset.view === 'slack'") && fit.where[0] <= fit.where[1] + 1;
    const cut = !fit.shown || whole || (fit.where[0] > fit.where[1] && fit.ellipsis === 'ellipsis');
    check(`${w}: a long channel name in the thread header shrinks with an ellipsis, and the title stays whole`, fit.head[0] <= fit.head[1] + 1 && fit.title[0] <= fit.title[1] + 1 && cut, fit);
    await shot(`${w}-head-long-channel.png`);
  }
  delete state.over.head;
  push('head');
  await size(760, 900);
  const over = await js(`(() => { const out = {}; for (const id of ['chan-stream', 'stream', 'list']) { const e = document.getElementById(id); out[id] = [e.scrollWidth, e.clientWidth]; } return out; })()`);
  check('760: no column scrolls sideways', Object.values(over).every(([s, c]) => s <= c + 1), over);
  await size(1440, 900);
}

// ---------- 1b. hostile strings everywhere ----------
if (run('hostile')) {
  await scene('hostile');
  await sleep(300);
  const bad = `document.querySelectorAll('[onerror], b[data-x], img[src="x"], a[href^="javascript"], [onmouseover]').length`;
  check('hostile: no injected element after every part applied', (await js(bad)) === 0, await js(bad));
  const text = await js(`document.body.innerText.includes('<img src=x onerror=alert(1)>')`);
  check('hostile: the strings show as text', text, text);
  const labels = await js(`[...document.querySelectorAll('.buttons > *')].map((e) => e.tagName + ':' + (e.dataset.url || ''))`);
  check('hostile: the javascript: link button is a label, the https one a button', labels.length === 6, labels);
  // The confirmation of a button that asks first, its words as text.
  const ts = ids.hostile;
  // The reader's own click (asReader): a press acts only in one.
  await tab.asReader(`(() => { const b = [...document.querySelectorAll('#thread button.press')].find((x) => x.textContent.startsWith('P')); b.scrollIntoView({ block: 'center' }); b.click(); })()`);
  await sleep(300);
  check('hostile: the confirmation draws Slack\'s words as text', (await js(bad)) === 0 && (await js(`!!document.querySelector('.notice.confirm')`)), await js(`document.querySelector('.notice.confirm')?.innerText`));
  await key('Escape');
  // Selection, bar, picker, notes on the hostile message.
  await js(`document.querySelector('#thread article.msg .body').click()`);
  await key('r');
  await sleep(300);
  await key('Escape');
  check('hostile: selecting and the picker inject nothing', (await js(bad)) === 0, await js(bad));
  await shot('1440-hostile.png');
  await reload();
}

// ---------- 2. key line at 760 ----------
if (run('keyline')) {
  await size(760, 900);
  await scene('nothread');
  await click(`${by('c', ids.own)} .body p`);
  const kl = await js(`(() => { const h = document.getElementById('hints'); const r = h.getBoundingClientRect(); return { line: [...h.children].map((e) => ({ t: e.textContent.trim().replace(/\\s+/g, ' '), cut: e.getBoundingClientRect().right > r.right - 20 })), scroll: h.scrollWidth, width: h.clientWidth }; })()`);
  check('760, own channel message selected: every hint fits the key line', kl.scroll <= kl.width, kl);
  // P1.5: in the t3 look's Slack view f pins the message's thread, after
  // Open thread.
  const pins = await js("document.documentElement.dataset.look === 't3' && frameEl.dataset.view === 'slack'");
  const first = pins ? ['jk Move', 'r React', '↵ Open thread', 'f Pin', 'i Write'] : ['jk Move', 'r React', '↵ Open thread', 'i Write'];
  check(`... the line keeps the most useful first (Move, React, Open thread,${pins ? ' Pin,' : ''} Write) and drops from its end`, first.every((t, i) => kl.line[i]?.t === t), kl.line.map((x) => x.t));
  // What shows at the line's right: "Ctrl+K Actions" (palette.js) and
  // "? All keys" end it at every width, and the hints give way to them.
  const lineEnd = () => js(`[...document.getElementById('keyline-right').children].filter((e) => !e.hidden).map((e) => e.textContent).join(' ').replace(/\\s+/g, ' ').trim()`);
  check('... and always ends with "Ctrl+K Actions" and "? All keys"', (await lineEnd()) === 'Ctrl+K Actions ? All keys', await lineEnd());
  check('... with More next, ahead of the actions its menu lists', !kl.line[first.length] || kl.line[first.length].t === 'M More', kl.line.map((x) => x.t));
  await shot('760-keyline-own-selected.png');
  // Writing at 760: Esc stays; Mention and Emoji, which the box has
  // buttons for, go first.
  await click('#col-chan .dock textarea');
  const w760 = await keyline();
  check('760, writing: the line keeps Send, New line and Esc Stop writing', ['↵ Send', 'Shift+↵ New line', 'Esc Stop writing'].every((t, i) => w760[i] === t), w760);
  await key('Escape');
  // ? opens every key, built from what the page registers, in its groups.
  await key('?');
  const all = await js(`(() => { const p = document.querySelector('.allkeys'); if (!p || p.hidden) return null; return { groups: [...p.querySelectorAll('h3')].map((h) => h.textContent), rows: [...p.querySelectorAll('.row')].map((r) => r.textContent.replace(/\\s+/g, ' ').trim()) }; })()`);
  check('? opens All keys with its groups', all && all.groups.join() === "Move,Write,On the selected message,Image viewer,Thread,Threads, Activity and Drafts,Inbox,slk's commands,Marks,Pins and bookmarks,Search in the conversation,Look,Pinned threads,New thread,Claude Code panel,Widths,Settings", all);
  const want = ['j ↓ Down', 'g g First', 'h l Move between columns', 'Ctrl+B Show or hide the channel list', 'i Reply, Write', '↵ Choose, in an open list', '↵ ⌘+↵ Ctrl+↵ Send', 'Shift+↵ In a list or a quote: the next item or quoted line, New line', 'Esc Close, Stop writing', '@ Mention', ': Emoji', 'r React…', '↵ Open thread, Put a message that was not sent back in the box', 'E Edit', 'D Delete message…, Dismiss a message that was not sent', 'b Respond', 'Ctrl+] q Close thread',
    // Each round-3 feature's keys: files, the More menu, the headers, moving.
    'Alt+↵ Send to channel too', '/ Commands, in an empty box', 'd Download', 'v View image', 'I Load images…', '← → h l Previous, next', 'Esc Close, Stop writing',
    'M More for this message…', 'y Copy text', 'C Y Copy link', 'c Copy code block or URL', 'O Open link in herdr tab', 'Alt+O Open link in herdr pane', 'L Show who reacted', 'F Forward…', 'x Remove a link preview…', 'U Mark unread',
    ': Open slk\'s command line', 'H Copy the huddle link', 'S Save thread as a file', 'Ctrl+R Reload connections',
    'a Go to next unread conversation', 'A Go to previous unread conversation', 'Z Go to previous mention', 'Ctrl+H Go back', 'Ctrl+L Go forward', 'Ctrl+A Open or leave Activity', 'P Open a pasted Slack link…'];
  check('... listing the keys the page registers', all && want.every((w) => all.rows.includes(w)), { missing: all && want.filter((w) => !all.rows.includes(w)), rows: all?.rows });
  check('... and the key line offers ↑↓ Scroll, / Search and Esc Close', (await keyline()).join() === '↑↓ Scroll,/ Search,Esc Close', await keyline());
  await shot('760-all-keys.png');
  const n0 = posts.length;
  await key('r');
  check('keys do nothing behind it', (await js(`document.getElementById('emoji-picker').hidden`)) && posts.length === n0, null);
  await key('Escape');
  check('Esc closes it', await js(`!document.querySelector('.allkeys') || document.querySelector('.allkeys').hidden`), null);
  await key('?');
  await key('?');
  check('? closes it too', await js(`!document.querySelector('.allkeys') || document.querySelector('.allkeys').hidden`), null);
  await click(`#keyline-right button:last-of-type`);
  check('a click on "? All keys" opens it', await js(`!!document.querySelector('.allkeys') && !document.querySelector('.allkeys').hidden`), null);
  await key('Escape');
  await click('#col-chan .dock textarea');
  await key('?');
  check('in a box, ? types a ?', (await js(`document.querySelector('#col-chan .dock textarea').value`)) === '?' && (await js(`!document.querySelector('.allkeys') || document.querySelector('.allkeys').hidden`)), null);
  await key('Escape');
  // The close-thread refusal shows under the thread's header, whole. q
  // moves the keys, but refused in place it moved nothing: nothing holds.
  await scene('thread', true);
  // slk opened the thread over the box the reader left the keys in: the
  // page says nothing of it, and his q below is the thread's.
  check('760: slk\'s thread over the channel box says nothing of it', !/Keys held|slk moved|on its own/.test(await js('document.body.innerText')));
  autoAnswer = false;
  const nq = posts.length;
  await key('q');
  for (let i = 0; i < 100 && posts.length === nq; i++) await sleep(20);
  const qp = posts.at(-1);
  answer(qp.id, 'refused', 'slk is writing a message in the terminal. Send it or press Esc there first.');
  await sleep(300);
  const right = await js(`(() => { const n = document.querySelector('#col-main .head-note'); const c = document.getElementById('col-main').getBoundingClientRect(); const r = n?.getBoundingClientRect(); return { text: n?.textContent || '', whole: !!r && r.width > 0 && r.right <= c.right && n.scrollWidth <= n.clientWidth + 1, keyline: document.getElementById('keyline').textContent }; })()`);
  check('760: a refusal of q shows whole under the thread\'s header, and, slk\'s place as it was, holds nothing', right.text.startsWith('slk is writing') && right.whole && !right.keyline.startsWith('Keys held'), right);
  await shot('760-keyline-refusal.png');
  await tab.endHold();
  autoAnswer = true;
  await size(1440, 900);
  await reload();
}

// ---------- 3. the edit box across an unrelated batch ----------
if (run('edit')) {
  await scene('nothread');
  await click(`${by('c', ids.own)} .body p`);
  await key('E');
  await sleep(300);
  const opened = await js(`!!document.querySelector('.editor textarea') && document.activeElement === document.querySelector('.editor textarea')`);
  check('E opens the edit box with the cursor in it', opened, opened);
  await js(`(() => { const a = document.querySelector('.editor textarea'); window.__ends = 0; window.__blurs = 0; a.addEventListener('compositionend', () => window.__ends++); a.addEventListener('blur', () => window.__blurs++); a.setSelectionRange(a.value.length, a.value.length); })()`);
  await type(' more words');
  // An IME composition in progress, then an unrelated part changes (the
  // list: an unread elsewhere).
  await cdp('Input.imeSetComposition', { text: 'にほ', selectionStart: 2, selectionEnd: 2 });
  await sleep(100);
  const before = await js(`(() => { const a = document.querySelector('.editor textarea'); return { value: a.value, ends: window.__ends }; })()`);
  push('list');
  await sleep(400);
  const after = await js(`(() => { const a = document.querySelector('.editor textarea'); return { value: a.value, ends: window.__ends, blurs: window.__blurs, focused: document.activeElement === a }; })()`);
  check('an unrelated part (the list) arriving mid-composition leaves the edit box alone (no blur, composition not ended)', after.ends === before.ends && after.blurs === 0, { before, after });
  await cdp('Input.imeCommitComposition', { text: 'にほ' }).catch(() => {});
  await key('Escape');
  // The same for the channel's message box (outside every part).
  await click('#col-chan .dock textarea');
  await js(`(() => { const a = document.querySelector('#col-chan .dock textarea'); window.__e2 = 0; window.__b2 = 0; a.addEventListener('compositionend', () => window.__e2++); a.addEventListener('blur', () => window.__b2++); })()`);
  await cdp('Input.imeSetComposition', { text: 'にほ', selectionStart: 2, selectionEnd: 2 });
  push('list');
  await sleep(400);
  const box = await js(`({ ends: window.__e2, blurs: window.__b2 })`);
  check('control: the channel box keeps its composition across the same batch', box.ends === 0 && box.blurs === 0, box);
  await cdp('Input.imeCommitComposition', { text: '' }).catch(() => {});
  await reload();
}

// ---------- 3b. undo in the edit box across a batch ----------
if (run('undo')) {
  await scene('nothread');
  await click(`${by('c', ids.own)} .body p`);
  await key('E');
  await sleep(300);
  await js(`(() => { const a = document.querySelector('.editor textarea'); a.setSelectionRange(a.value.length, a.value.length); })()`);
  await type(' typed');
  const ctl = await js(`(() => { document.execCommand('undo'); return document.querySelector('.editor textarea').value.endsWith(' typed'); })()`);
  await type(' typed');
  push('list');
  await sleep(400);
  const after = await js(`(() => { document.execCommand('undo'); return document.querySelector('.editor textarea').value.endsWith(' typed'); })()`);
  check('undo in the edit box still takes back the last typing after an unrelated batch (control: undo works with no batch)', !ctl && !after, { undoneWithoutBatch: !ctl, undoneAfterBatch: !after });
  await key('Escape');
  await reload();
}

// ---------- 3c. a reconnect ----------
if (run('reconnect')) {
  await scene('nothread');
  // Scroll the channel up a little, select a message, open the picker.
  await click(`${by('c', ids.code)} .body p`);
  await js(`document.getElementById('chan-stream').scrollTop = 0`);
  await sleep(200);
  const before = await js(`({ top: document.getElementById('chan-stream').scrollTop, sel: document.querySelector('.msg.sel')?.id })`);
  // The stream drops; slk empties every part when the last reader
  // leaves (Store.leave), and tells the page that reconnects the
  // versions only once it fed them again (Server.events waits for
  // Store.Fed): the same content, at new versions.
  for (const res of slk.streams) res.destroy();
  await sleep(700);
  push(...ALL);
  await sleep(600);
  const after = await js(`({ top: document.getElementById('chan-stream').scrollTop, max: document.getElementById('chan-stream').scrollHeight - document.getElementById('chan-stream').clientHeight, sel: document.querySelector('.msg.sel')?.id })`);
  check('a reconnect keeps the reader\'s place and selection in the channel', after.sel === before.sel && Math.abs(after.top - before.top) < 5, { before, after });
  await reload();
}

// ---------- 4. a message's keys with the keyboard in the list ----------
if (run('delete-list')) {
  await scene('nothread');
  await click(`${by('c', ids.own)} .body p`);
  await key('h');
  const w0 = await where();
  posts.length = 0;
  for (const k of ['D', 'r', 'E', 'i', 'q', 'b']) await key(k);
  const after = await js(`({ ask: !!document.querySelector('.ask-delete'), picker: !document.getElementById('emoji-picker').hidden, editor: !!document.querySelector('.editor textarea')?.isConnected, field: document.activeElement?.tagName, where: document.getElementById('frame').classList.contains('list-keys') })`);
  check('keyboard in the list: D, r, E, i, q and b do nothing', w0 === 'list' && posts.length === 0 && !after.ask && !after.picker && !after.editor && after.field === 'BODY' && after.where, { w0, posts: posts.map((p) => p.type), after });
  await key('Enter');
  await sleep(300);
  const types = posts.map((p) => p.type);
  check('... and Enter there opens the row\'s conversation only', types.join() === 'open-conversation', types);
  await reload();
}

// ---------- 5. a batch between mousedown and mouseup on a bar button ----------
if (run('bar-click')) {
  await scene('nothread');
  const r = await js(`(() => { const el = document.querySelector('${by('c', ids.parent)}'); el.scrollIntoView({ block: 'center' }); const b = el.getBoundingClientRect(); return [b.left + 100, b.top + 20]; })()`);
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r[0], y: r[1] });
  await settle();
  const btn = await js(`(() => { const b = document.querySelector('${by('c', ids.parent)} > .acts [data-action="react"]'); if (!b) return null; const x = b.getBoundingClientRect(); return [x.left + x.width / 2, x.top + x.height / 2]; })()`);
  posts.length = 0;
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: btn[0], y: btn[1] });
  // A reader looks before he clicks: the cell's own scroll moved the bar
  // a moment ago, and the page lets a press on what moved wait its still
  // time (page.js, stillUnder).
  await tab.untilClickActs(btn);
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: btn[0], y: btn[1], button: 'left', clickCount: 1 });
  push('outcomes'); // any batch: another action settling, an unread elsewhere
  await sleep(300);
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: btn[0], y: btn[1], button: 'left', clickCount: 1 });
  await settle();
  const opened = await js(`!document.getElementById('emoji-picker').hidden`);
  check('a click on React in the hover bar works when a batch lands mid-click', opened, { opened, posts: posts.map((p) => p.type) });
  await reload();
}

// ---------- 6. picker, bar and states: shots ----------
if (run('states')) {
  for (const [w, h] of [[1440, 900], [760, 900]]) {
    await size(w, h);
    await scene('thread');
    // The bar over a run's later message (the line above it is long).
    // A scene before this one had no thread: this one is new to him, and
    // his click arriving in it holds the keys until he goes on.
    await click(`${by('m', ids.reply)} .body p`);
    await sleep(150);
    if (await js('slk.holding()')) {
      await tab.endHold();
      await click(`${by('m', ids.reply)} .body p`);
    }
    await shot(`${w}-bar-on-run.png`);
    // The picker on the newest reply, near the box, whole once slk has
    // fed the emoji list again after the page's first search drew it (slk
    // answers the picker's ask with the list it read anew, often after
    // that search). At 860 tall the picker needs the messages to scroll
    // at 1440 too.
    for (const ph of [h, 860]) {
      await size(w, ph);
      await key('G');
      await key('r');
      await sleep(400);
      state.emojiGen++;
      push('emoji');
      await sleep(400);
      const pk = await js(`(() => { const p = document.getElementById('emoji-picker'); const r = p.getBoundingClientRect(); const s = p.parentElement.getBoundingClientRect(); const dock = document.querySelector('#compose').getBoundingClientRect(); return { top: r.top, bottom: r.bottom, streamTop: s.top, streamBottom: s.bottom, dockTop: dock.top, scrollTop: p.parentElement.scrollTop }; })()`);
      check(`${w}x${ph}: the picker on the newest reply shows whole above the box after slk feeds the list again`, !(await js(`document.getElementById('emoji-picker').hidden`)) && pk.top >= pk.streamTop - 1 && pk.bottom <= Math.min(pk.streamBottom, pk.dockTop) + 1, pk);
      if (ph === h) await shot(`${w}-picker-newest.png`);
      await key('Escape');
    }
    await size(w, h);
    await scene('nothread');
    autoAnswer = false;
    // Refused and failed notes; saving and deleting tags; sending reply.
    await click(`${by('c', ids.parent)} button.react.mine`);
    answer(posts.at(-1).id, 'refused', 'That message is no longer in the conversation, so nothing was sent.');
    await click(`${by('c', ids.long)} .body p`);
    await key('r');
    await sleep(200);
    await key('Escape');
    await click(`${by('c', ids.code)} .body p`);
    await key('Escape');
    // A failed open-thread on the code message.
    await key('Enter');
    answer(posts.at(-1).id, 'failed', 'Slack did not open the thread (ratelimited).');
    // The open moves the keys: its failure holds them until he goes on.
    await sleep(200);
    await tab.endHold();
    autoAnswer = true;
    await click(`${by('c', ids.own)} .body p`);
    await key('E');
    await sleep(300);
    await js(`document.querySelector('.editor textarea').value += ' (later)'`);
    autoAnswer = false;
    // The save is the edit; the edit box's ask of how the saved text
    // will read (draft-preview, edit.js) is posted after it.
    const edits = () => posts.filter((p) => p.type === 'edit');
    const saved = edits().length;
    await key('Enter');
    for (let i = 0; i < 100 && edits().length === saved; i++) await sleep(20);
    answer(edits().at(-1).id, 'pending');
    await sleep(300);
    // The press confirm.
    await click(`${by('c', ids.bot)} button.btn.press.main`);
    await sleep(200);
    await shot(`${w}-states-channel.png`);
    await key('Escape');
    await click(`${by('c', ids.bot)} button.btn.press:not(.main)`);
    await sleep(200);
    await shot(`${w}-states-pressing.png`);
    // Delete question on own.
    state.over = {};
    await reload();
    await scene('nothread');
    await click(`${by('c', ids.own)} .body p`);
    await key('D');
    await sleep(200);
    await shot(`${w}-delete-question.png`);
    await key('Enter');
    await sleep(200);
    await shot(`${w}-deleting.png`);
    autoAnswer = true;
    await reload();
    // The channel box sending and failed.
    await scene('nothread');
    autoAnswer = false;
    await click('#col-chan .dock textarea');
    await type('A message that Slack will refuse.');
    await key('Enter');
    await sleep(200);
    await shot(`${w}-box-sending.png`);
    // The send, not the box's ask of how its words will read
    // (draft-preview), which is posted after it once the ask made as he
    // typed has run out.
    answer(posts.filter((p) => p.type === 'send').at(-1).id, 'failed', 'Slack did not take the message (channel_not_found).');
    await sleep(300);
    await shot(`${w}-box-failed.png`);
    autoAnswer = true;
    await reload();
  }
  await size(1440, 900);
}

// ---------- 6b. the bar and the text around its message ----------
if (run('barcover')) {
  // Two runs, three short messages and five of full-width lines, then
  // another person's message. On each message, selected and under the
  // pointer, the bar covers no text of another message (the line above,
  // the message under it), and none of its own while one of its three
  // places outside the text is free: the top corner, the bottom corner,
  // under the message. With none free it stands inside its message: the
  // long run's fourth message is one line that fills the column at each
  // width (oneLine), between two messages of full lines.
  const msg = (ts, cont, name, text) => `<article class="msg${cont ? ' cont' : ''}" id="m-${ts}"><time class="time" title="Today at 9:${ts.slice(8, 10)} AM">9:${ts.slice(8, 10)}${cont ? '' : '<span class="ampm">AM</span>'}</time><div class="main">${cont ? '' : `<div class="who"><span class="name">${name}</span></div>`}<div class="body"><p>${text}</p></div></div></article>`;
  const long = 'Can you check whether the kiosk at Pier 9 still drops queued rentals after the update, and if it does, send me the log from the last offline window so I can compare it with the one from Dockside before Monday.';
  const runs = {
    short: [['1764925810.000100', 'Yes.'], ['1764925820.000100', 'On it.'], ['1764925830.000100', 'Done.']],
    long: [['1764925840.000100', long], ['1764925844.000100', long + ' Then the same for the ferry terminal kiosks, which went offline twice on Saturday afternoon.'], ['1764925848.000100', long], ['1764925852.000100', long], ['1764925856.000100', long]],
  };
  const full = runs.long[3][0];
  const html = (line) => '<div class="msgs" data-team="T1" data-thread="C1/1764925800.000100"><div class="day" id="d-1764925800.000100">Today</div>'
    + msg('1764925800.000100', false, 'Person Bravo', 'Does anyone know why the nightly export stopped writing the second file?')
    + runs.short.map(([ts, t], i) => msg(ts, i > 0, 'Person Echo', t)).join('')
    + runs.long.map(([ts, t], i) => msg(ts, i > 0, 'Person Delta', ts === full ? line : t)).join('')
    + msg('1764925859.000100', false, 'Person Bravo', 'Thanks, that is the one.') + '</div>';
  // oneLine is short words that fill one line of the message full at the
  // window's width and no more: as many as its line holds, measured in
  // the message's own type.
  const oneLine = () => js(`(() => {
    const p = document.querySelector(${JSON.stringify(`${by('m', full)} .body p`)});
    const cs = getComputedStyle(p);
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = [cs.fontStyle, cs.fontWeight, cs.fontSize, cs.fontFamily].join(' ');
    ctx.letterSpacing = cs.letterSpacing;
    const words = 'so it is on at the end of the day as we do it'.split(' ');
    let line = words[0];
    for (let i = 1; ctx.measureText(line + ' ' + words[i % words.length]).width < p.clientWidth - 6; i++) line += ' ' + words[i % words.length];
    return line;
  })()`);
  // cover is where the bar of message ts stands (at), whose text that
  // shows lies under it there (hits), and which of the three places
  // outside the text hold none (free), in the order the page tries them.
  const cover = (ts) => js(`(() => {
    const el = document.getElementById(${JSON.stringify('m-' + ts)});
    const b = el.querySelector(':scope > .acts');
    if (!b) return { bar: null, hits: [], free: [] };
    const hits = () => {
      const bar = b.getBoundingClientRect();
      const out = [];
      for (const [who, node] of [['message', el], ['above', el.previousElementSibling], ['below', el.nextElementSibling]]) {
        if (!node) continue;
        const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          if (!n.data.trim() || n.parentElement.closest('.acts') || getComputedStyle(n.parentElement).visibility === 'hidden') continue;
          range.selectNodeContents(n);
          for (const r of range.getClientRects()) if (r.width > 0 && r.right > bar.left && r.left < bar.right && r.bottom > bar.top && r.top < bar.bottom) out.push([who, n.data.slice(0, 20), Math.round(r.left), Math.round(r.top)]);
        }
      }
      return out;
    };
    const at = el.dataset.bar;
    const found = hits();
    const free = ['top', 'bottom', 'under'].filter((p) => { el.dataset.bar = p; return !hits().length; });
    el.dataset.bar = at;
    const bar = b.getBoundingClientRect();
    return { bar: [bar.left, bar.top, bar.right, bar.bottom].map(Math.round), at, free, hits: found };
  })()`);
  const stood = new Set();
  for (const w of [400, 760, 1440]) {
    await size(w, 900);
    await scene('thread');
    state.over.thread = html(long);
    push('thread');
    await settle();
    state.over.thread = html(await oneLine());
    push('thread');
    await settle();
    for (const how of ['selected', 'under the pointer']) {
      for (const [run, list] of Object.entries(runs)) {
        for (const [ts] of list) {
          if (how === 'selected') {
            await click(`${by('m', ts)} .body p`);
            await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
          } else {
            const [x, y] = await js(`(() => { const p = document.querySelector(${JSON.stringify(`${by('m', ts)} .body p`)}); p.scrollIntoView({ block: 'nearest' }); const r = p.getBoundingClientRect(); return [r.left + 20, r.top + 8]; })()`);
            await tab.mouse(x + 3, y + 3, false);
            await tab.mouse(x, y, false);
          }
          await settle();
          const c = await cover(ts);
          stood.add(c.at);
          check(`${w}, a run of ${run} messages, ${ts.slice(8, 10)} ${how}: the bar covers no text of another message, and none of its own while its top corner, its bottom corner or the place under it is free`,
            !!c.bar && c.hits.every(([who]) => who === 'message') && c.at === (c.free[0] || 'inside') && (c.at === 'inside' || !c.hits.length), c);
          if (ts === list[1][0] || ts === full) await shot(`${w}-bar-run-${run}${ts === full ? '-one-full-line' : ''}${how === 'selected' ? '' : '-pointer'}.png`);
        }
      }
    }
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
    await reload();
  }
  check('the runs put the bar in each of its places: top, bottom, under and inside', ['top', 'bottom', 'under', 'inside'].every((p) => stood.has(p)), [...stood]);
  await size(1440, 900);
}

// ---------- 6c. the newest message when the box starts writing ----------
if (run('boxgrow')) {
  for (const [w, h] of [[760, 900], [1440, 900]]) {
    await size(w, h);
    await scene('nothread');
    await js(`(() => { const s = document.getElementById('chan-stream'); s.scrollTop = s.scrollHeight; })()`);
    await sleep(300);
    const m = `(() => { const s = document.getElementById('chan-stream'); const last = [...document.querySelectorAll('#channel article.msg')].at(-1).querySelector('.body').getBoundingClientRect(); const dockEl = document.querySelector('#col-chan .dock'), dock = dockEl.getBoundingClientRect(); return { lastBottom: Math.round(last.bottom), dockTop: Math.round(dock.top), fade: parseFloat(getComputedStyle(dockEl, '::before').height), atBottom: s.scrollTop + s.clientHeight >= s.scrollHeight - 4 }; })()`;
    const rest = await js(m);
    await click('#col-chan .dock textarea');
    await sleep(300);
    const writing = await js(m);
    await type('one line');
    await sleep(200);
    const typed = await js(m);
    check(`${w}: the newest message stays clear of the box and of its fade as the box starts writing`, writing.fade > 0 && writing.lastBottom <= writing.dockTop - writing.fade && typed.lastBottom <= typed.dockTop - typed.fade, { rest, writing, typed });
    await shot(`${w}-box-writing-newest.png`);
    await reload();
  }
  await size(1440, 900);
}

// ---------- 6d. after sending a long message, is it in view? ----------
if (run('sendshrink')) {
  await size(1440, 900);
  await scene('nothread');
  await js(`(() => { const s = document.getElementById('chan-stream'); s.scrollTop = s.scrollHeight; })()`);
  await click('#col-chan .dock textarea');
  autoAnswer = false;
  // The page draws a frame after each key, as it does between any two
  // keys he types: this check's keys come faster than frames, and a
  // stream the box's measure pulled off its end was then put back with
  // the next line's growth (box-contract's stream rows hold every box
  // to it).
  const frame = () => js('new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(0))))');
  await type('first line of a longer note');
  await frame();
  for (const l of ['second line', 'third line', 'fourth line']) {
    await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 8 });
    await cdp('Input.dispatchKeyEvent', { type: 'char', key: 'Enter', text: '\r', modifiers: 8 });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 8 });
    await frame();
    await type(l);
    await frame();
  }
  await sleep(300);
  const before = await js(`({ rows: document.querySelector('#col-chan .dock textarea').value.split('\\n').length, dockTop: Math.round(document.querySelector('#col-chan .dock').getBoundingClientRect().top) })`);
  await key('Enter');
  // The send goes behind the box's write into slk's box, and the words
  // show plain once no drawing of slk's came for them (this stub draws
  // none).
  await sleep(200);
  const id = posts.filter((p) => p.type === 'send').at(-1).id;
  const sendWord = await js(`(() => { const b = document.querySelector('#col-chan .dock .send'); return { text: b.textContent.replace(/\\s+/g, ' ').trim(), ready: b.classList.contains('ready') }; })()`);
  const own = await js(`(() => { const m = document.querySelector('#channel .unsent-msgs > .msg'); const s = document.getElementById('chan-stream'); return m ? { lines: m.querySelectorAll('.body br').length + 1, mark: m.querySelector('.time').textContent, hiddenPx: Math.max(0, Math.round(m.getBoundingClientRect().bottom - document.querySelector('#col-chan .dock').getBoundingClientRect().top)), atBottom: s.scrollHeight - s.scrollTop - s.clientHeight < 1 } : null; })()`);
  check('Enter empties the box, whose Send rests, and the 4-line message shows whole above it at once, marked Sending', sendWord.text.startsWith('Send ') && !sendWord.ready && own?.lines === 4 && own.mark === 'Sending' && own.hiddenPx === 0 && own.atBottom, { sendWord, own });
  // slk shows the placeholder ("Sending") and says pending, in one batch.
  const chanHTML = fs.readFileSync(path.join(FIX, 'nothread', 'channel.html'), 'utf8');
  state.over.channel = chanHTML.slice(0, -'</div>'.length) + `<article class="msg pending own" id="c-local:9"><span class="time sending">Sending</span><div class="main"><div class="who"><span class="name">Person Delta</span></div><div class="body"><p>first line of a longer note<br>second line<br>third line<br>fourth line</p></div></div></article></div>`;
  state.outcomes.push([id, 'pending']);
  push('channel', 'outcomes');
  await sleep(600);
  const after = await js(`(() => { const s = document.getElementById('chan-stream'); const last = document.getElementById('c-local:9').getBoundingClientRect(); const dock = document.querySelector('#col-chan .dock').getBoundingClientRect(); return { lastBottom: Math.round(last.bottom), dockTop: Math.round(dock.top), hiddenPx: Math.max(0, Math.round(last.bottom - dock.top)), atBottom: s.scrollTop + s.clientHeight >= s.scrollHeight - 4, box: document.querySelector('#col-chan .dock textarea').value }; })()`);
  check('after sending a 4-line message, the message just sent shows whole above the box', after.hiddenPx === 0 && after.atBottom, { before, after });
  await shot('1440-after-send-long.png');
  autoAnswer = true;
  await reload();
}

// ---------- 7. memory and listeners over many batches ----------
if (run('memory')) {
  await scene('nothread');
  const chanHTML = fs.readFileSync(path.join(FIX, 'nothread', 'channel.html'), 'utf8');
  const tail = '</div>';
  const one = (i) => `<article class="msg" id="c-${2000000000 + i}.000100"><time class="time" title="Today at 2:0${i % 10} PM">2:0${i % 10}<span class="ampm">PM</span></time><div class="main"><div class="who"><span class="name">Person ${i % 7}</span></div><div class="body"><p>message number ${i} with <strong>bold</strong> words</p></div></div></article>`;
  let window = [];
  const counters = async () => {
    await cdp('HeapProfiler.collectGarbage');
    const c = await cdp('Memory.getDOMCounters');
    const h = await cdp('Runtime.getHeapUsage');
    return { nodes: c.nodes, listeners: c.jsEventListeners, heapMB: +(h.usedSize / 1e6).toFixed(2) };
  };
  await click(`${by('c', ids.own)} .body p`);
  const counts = [];
  for (let i = 0; i < 2000; i++) {
    window.push(one(i));
    if (window.length > 200) window.shift();
    state.over.channel = chanHTML.slice(0, -tail.length) + window.join('') + tail;
    state.outcomes.push([`o${i}`, 'done']);
    if (state.outcomes.length > 16) state.outcomes.shift();
    push('channel', 'outcomes', ...(i % 5 === 0 ? ['list'] : []));
    await sleep(i % 50 === 0 ? 60 : 8);
    if (i === 199 || i === 999 || i === 1999) {
      await sleep(500);
      counts.push({ at: i + 1, ...(await counters()) });
    }
  }
  console.log('memory', JSON.stringify(counts));
  check('2,000 batches: DOM nodes and listeners stay flat after the window fills', counts[2].nodes <= counts[0].nodes * 1.1 && counts[2].listeners <= counts[0].listeners + 5, counts);
  check('... and the heap does not grow past 10 MB more', counts[2].heapMB - counts[0].heapMB < 10, counts);
  const tracked = await js(`slk.tracked.size`);
  console.log('tracked', tracked);
  await reload();
}

check('no script errors', tab.scriptErrors().length === 0, consoleLines);
done();
