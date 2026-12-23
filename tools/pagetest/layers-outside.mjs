// A press outside the top layer (page.js, outsidePress), generated from
// the layers the walks open: under each, a press on each kind of target
// outside it (a channel message, a link in one, the thread's title, the
// reply box, the channel's box, the key line, its hint that closes the
// layer, the channel list) and the window to 760 wide and back, each with
// nothing changed and after slk's change (it moved the channel, or under
// a question about a message of #kiosk-app another person's new message
// there). Each cell presses with the mouse's
// left button; each one with nothing changed presses a second time
// another way, the ways taking turns (the middle button, the right
// button, a pen, a touch), so every target meets each way across the
// kinds. Each press checks the outcome its kind declares, whatever the
// way: a kind that closes it closes it and does nothing else (no tab, no
// post, no selection, no cursor in a field); one that closes it and acts
// closes it and does what the same press does with no layer open (a
// middle press on a link opens its tab once); the form keeps the cursor.
// The key line is no outside: a press on it closes no layer and takes no
// cursor, and a click on a hint is its key. A press that held does
// nothing once the hold ends, and a layer that draws nothing
// (drawsNothing) keeps its key line prompt and the cursor where it was.
// Then that no hold names a change when only his cursor moved, the
// page's rule for the cursor and the layers (lib's layerRule, after every
// act), and that one Esc then closes the top layer. Invented content.
import { check, done, deadlineIn, sleep, assets } from './lib.mjs';
import { reset, caughtUp, reload } from './holdwalk/table.mjs';
import { layers, page, js, s, state, isOpen, t3 } from './layers/setup.mjs';
import fs from 'node:fs';
import path from 'node:path';

deadlineIn(9_000_000);
state.refuse = () => false;
const only = process.env.LAYER ? process.env.LAYER.split(',') : null;
const VIEWS = ['view-apphome', 'view-drafts', 'view-activity', 'view-threads'];
// older (slk's request for older history) is quiet too: under the confirm
// question a press on the channel's box sent it in 3 of 70 cells (7 runs,
// on 9ba668fa as with this change), and the press did the same.
const quiet = new Set(['seen', 'look', 'typing', 'read', 'draft', 'draft-preview', 'emoji-list', 'forward-list', 'message-more', 'jump-list', 'complete-list', 'people-list', 'profile', 'shortcut-list', 'older']);

// The outcomes as page.js declares them, read from its table.
const pageJS = fs.readFileSync(path.join(assets, 'page.js'), 'utf8');
const table = pageJS.match(/^const outsidePress = \{\n([\s\S]*?)^\};/m)[1];
const outcome = Object.fromEntries([...table.matchAll(/(?:'([a-z-]+)'|\b([a-z]+)):\s*'([a-z ]+)'/g)].map((m) => [m[1] || m[2], m[3]]));

class NA extends Error {}
class CellDone extends Error {} // a cell whose checks are all made
// center is a point of the first element of selector that its column's
// stream shows: a layer that scrolled the stream (a question selects its
// message) leaves the first message above it, under the column's header.
const center = (selector) => js(`(() => { for (const e of document.querySelectorAll(${JSON.stringify(selector)})) { const r = e.getBoundingClientRect(); if (!r.width) continue; const x = Math.round(r.left + Math.min(r.width / 2, 60)), y = Math.round(r.top + Math.min(r.height / 2, 10)); const c = e.closest('.stream')?.getBoundingClientRect(); if (c && (y < c.top || y > c.bottom)) continue; return [x, y]; } return null; })()`);
const at = async (selector) => { const xy = await center(selector); if (!xy) throw new NA(`nothing at ${selector}`); return xy; };
// What is at a point: the layer's own element, the key line, or else.
const hitAt = (xy) => js(`(() => { const e = document.elementFromPoint(${xy[0]}, ${xy[1]}); const t = slk.top(); return !e ? 'nothing' : t?.el?.()?.contains(e) ? 'the layer' : e.closest('#keyline, #held') ? 'the key line' : 'outside'; })()`);
const keylineGap = () => js(`(() => { const k = document.getElementById('keyline'); const r = k.getBoundingClientRect(); for (let x = Math.round(r.right) - 4; x > r.left; x -= 6) { const e = document.elementFromPoint(x, Math.round(r.top + r.height / 2)); if (e && k.contains(e) && !e.closest('button, a, input, kbd, [role=button], .hint')) return [x, Math.round(r.top + r.height / 2)]; } return null; })()`);
// clearOfLayer moves a point within 12 px of the top layer's box 12 px
// away from it, on the same element: Chrome moves a touch that close to a
// control onto it (touch adjustment), and a touch 4 px left of the all
// keys panel lands in the panel, a press in the layer.
const clearOfLayer = (xy) => js(`(() => { const [x, y] = ${JSON.stringify(xy)}; const r = slk.top()?.el?.()?.getBoundingClientRect(); if (!r?.width) return [x, y]; const e = document.elementFromPoint(x, y); let [nx, ny] = [x, y]; if (x < r.left && x > r.left - 12) nx = r.left - 12; if (x > r.right && x < r.right + 12) nx = r.right + 12; if (y < r.top && y > r.top - 12) ny = r.top - 12; if (y > r.bottom && y < r.bottom + 12) ny = r.bottom + 12; [nx, ny] = [Math.round(nx), Math.round(ny)]; return document.elementFromPoint(nx, ny) === e ? [nx, ny] : [x, y]; })()`);
// The key line's hint that closes the top layer: its Esc hint, or a
// question's dismissal under another key (the join question's "↵ Cancel",
// its no button having the cursor).
const escHint = () => js(`(() => { const no = slk.ask.current()?.dismiss?.label; const b = [...document.querySelectorAll('#hints button')].find((b) => [...b.querySelectorAll('kbd')].some((k) => k.textContent.trim() === 'Esc')) || (no && [...document.querySelectorAll('#hints button')].find((b) => b.textContent.includes(no))); if (!b) return null; const r = b.getBoundingClientRect(); return r.width ? [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)] : null; })()`);
// A point in the channel list on no row, or under a layer's shade the
// shade there.
const listGap = () => js(`(() => { const l = document.getElementById('list'); if (!l) return null; const r = l.getBoundingClientRect(); const x = Math.round(r.left + r.width / 2); for (let y = Math.round(r.bottom) - 6; y > r.top; y -= 8) { const e = document.elementFromPoint(x, y); if (e && (!l.contains(e) || !e.closest('button, a, input, [role=option], [role=button], li, .row'))) return [x, y]; } return null; })()`);
const targets = {
  // Not the first message: selecting it also asks slk for older ones,
  // which a press on another does not, and a layer that scrolled the
  // stream leaves another message first on screen.
  // After slk moved the channel (#launches), one of its two messages that
  // is not selected, so the press can show whether it selects.
  'a channel message': { press: () => at(state.conv === 'C2' ? '#col-chan .stream-in article.msg:not(.sel) .body p' : '#col-chan .stream-in article.msg ~ article.msg .body p'), acts: 'selects it' },
  'a link in a message': { press: () => at('#col-chan .stream-in article.msg .body a[href]') },
  "the thread's title": { press: () => at('#head .head-in') },
  "the thread's reply box": { press: () => at('#box'), acts: 'takes the cursor', field: '#box' },
  "the channel's box": { press: () => at('#col-chan textarea'), acts: 'takes the cursor', field: '#col-chan textarea' },
  'the key line': { press: async () => (await keylineGap()) || Promise.reject(new Error('no empty point on the key line')), keyline: true },
  "the key line's hint that closes it": { press: async () => (await escHint()) || Promise.reject(new NA('no hint on its key line closes it')), keyline: true, hint: true },
  'the channel list': { press: async () => (await listGap()) || Promise.reject(new NA('no point in the channel list')) },
  'the window to 760 wide and back': { resize: true },
};
// The ways he presses: every cell with the mouse's left button, and each
// one with nothing changed a second time one of the others, taking turns.
const WAYS = ['middle', 'right', 'pen', 'touch'];
const clicks = (way) => way !== 'middle' && way !== 'right'; // a way whose press ends in a click
const mouseAt = (type, xy, button, buttons, pointerType = 'mouse') => page.cdp('Input.dispatchMouseEvent', { type, x: xy[0], y: xy[1], button, buttons, clickCount: type === 'mouseMoved' ? 0 : 1, pointerType });
async function pressWith(way, xy) {
  if (way === 'left') return page.mouse(xy[0], xy[1], true);
  await mouseAt('mouseMoved', xy, 'none', 0);
  await page.untilClickActs(xy);
  await js('slk.seenPaint?.() || null');
  if (way === 'touch') {
    await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    await page.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: xy[0], y: xy[1] }] });
    await page.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(150);
    await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
  } else {
    const [button, buttons, kind] = { middle: ['middle', 4, 'mouse'], right: ['right', 2, 'mouse'], pen: ['left', 1, 'pen'] }[way];
    await mouseAt('mousePressed', xy, button, buttons, kind);
    await mouseAt('mouseReleased', xy, button, 0, kind);
  }
  await page.ended();
  await page.keepsLayerRule(`a ${way} press at ${xy[0]},${xy[1]}`);
}
const closeOtherTabs = async () => {
  const href = await js('location.href');
  for (const t of await page.tabs()) {
    if (t.url === href) continue;
    const port = new URL(t.webSocketDebuggerUrl || 'ws://127.0.0.1:0/').port;
    if (port && port !== '0') await fetch(`http://127.0.0.1:${port}/json/close/${t.id}`).catch(() => {});
  }
  await page.cdp('Page.bringToFront', {}).catch(() => {});
};
// #launches' second message, so a press on a channel message there can
// land on one not selected, and a press on a link there has one.
const launchesMsg = '<article class="msg" id="c-2.0"><time class="time" title="Today">9:05<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Lee Park</span></div><div class="body"><p>Ship notes are in <a href="https://notes.example/ship" target="_blank" rel="noopener noreferrer">the doc</a>.</p></div></div></article>';
// A question about a message of #kiosk-app (remove-preview, join,
// confirm) closes when slk moves the channel (target.js, lost): under
// those, slk's change is another person's new message in #kiosk-app,
// which keeps the channel and the message the question is about.
const keepsChannel = new Set(['remove-preview', 'join', 'confirm']);
const kioskMsg = '<article class="msg" id="c-9.0"><time class="time" title="Today">9:58<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Lee Park</span></div><div class="body"><p>Dock three is charging again.</p></div></div></article>';
const newMessage = async () => {
  state.extra = { ...state.extra, channel: kioskMsg };
  s.push('channel');
  await caughtUp();
  await sleep(250);
  let ended = 0;
  for (let i = 0; i < 3 && (await js('slk.holding()')); i++, ended++) await page.endHold();
  return ended;
};
const changeChannel = async () => {
  state.conv = 'C2';
  state.extra = { ...state.extra, other: launchesMsg };
  s.push('channel-head', 'channel', 'channel-box', ...VIEWS, { by: '' });
  await caughtUp();
  await sleep(250);
  let ended = 0;
  for (let i = 0; i < 3 && (await js('slk.holding()')); i++, ended++) await page.endHold();
  return ended;
};
// The ground parts each kind of layer is over (page.js, layerActs): every
// ground part for a kind with no row.
const actsTable = pageJS.match(/^const layerActs = \{\n([\s\S]*?)^\};/m)[1];
const overEvery = (name) => { const m = actsTable.match(new RegExp(`(?:'${name}'|\\b${name}):\\s*'([a-z ]+)'`)); return !m || m[1] === 'every ground part'; };
// The part a target's press lands in.
const everyWay = new Set(["the channel's box", "the thread's reply box", 'the key line']);
const partOf = { 'a channel message': 'channel', "the channel's box": 'channel', "the thread's title": 'thread', "the thread's reply box": 'thread', 'the channel list': 'list' };
const here = () => js(`(() => { const a = document.activeElement; const t = slk.top(); const tg = t?.target?.(); const shown = document.getElementById('hints')?.textContent || ''; return JSON.stringify({ open: slk.layers.filter((l) => l.open()).map((l) => l.name), top: t?.name || '', drawn: !!t?.el?.(), nothing: !!t?.drawsNothing, prompt: !!t?.drawsNothing && !!t.mode?.active() && shown.includes(t.mode.hints()[0]?.label), target: tg ? String(tg.id || tg.ts || '') : '', inTop: !!t?.el?.()?.contains(a), on: !a || a === document.body ? 'the body' : a.tagName + (a.id ? '#' + a.id : '') + '.' + String(a.className).split(' ')[0], held: slk.holding(), cause: document.getElementById('held')?.dataset?.cause || '', selected: document.querySelector('#col-chan article.msg.sel')?.id || '' }); })()`).then(JSON.parse);
const isField = (sel) => js(`document.activeElement === document.querySelector(${JSON.stringify(sel)})`);
const fieldOf = async () => { for (const [tn, tg] of Object.entries(targets)) if (tg.field && (await isField(tg.field))) return tn; return ''; };
// A cell that sent anything or opened a tab is followed by slk settling
// what it left pending and a reload.
let dirty = false;
async function fresh() {
  if (state.extra) delete state.extra.other;
  if (state.extra) delete state.extra.channel;
  await page.size(1440, 900);
  await closeOtherTabs();
  if (dirty) {
    dirty = false;
    state.outcomes = state.outcomes.map(([id, st, why]) => [id, st === 'pending' ? 'done' : st, why]);
    s.push('outcomes');
    await caughtUp();
    await reload();
  }
  await reset({ thread: true, w: 1440 });
  // No message is selected: a press that selects one selects it in every
  // cell, whatever the cell before it left selected.
  await page.asReader('(picked.clear(), redrawSelection(), 0)');
  await page.endHold();
  // A right press selects the word under it, and the next press's click
  // then selects no message (pressSelects): each cell starts with none.
  await js('(getSelection().removeAllRanges(), 0)');
  await js('(window.__toasts = [], window.__toastOwn || (window.__toastOwn = slk.toast, slk.toast = (...a) => (window.__toasts.push(String(a[0])), window.__toastOwn(...a))), 0)');
}
const moved = 'The page moved. Click again.';
// What a press does with no layer open, each way on each target: what a
// press that closes a layer and acts must do beside closing it.
const ground = {};
let enterOn = []; // the messages the last enterAfter's posts name
async function measure(before, n0, tabs0) {
  await sleep(200);
  await caughtUp();
  const after = await here();
  const sent = s.posts.slice(n0).filter((p) => !quiet.has(p.type)).map((p) => p.type).sort();
  const tabs = (await page.tabs()).length - tabs0;
  if (sent.length || tabs) dirty = true;
  return { after, sent, tabs, field: await fieldOf(), selects: after.selected !== before.selected, opens: after.open.filter((n) => !before.open.includes(n)), refused: (await js('window.__toasts.slice()')).includes(moved) };
}
for (const [tn, tg] of Object.entries(targets)) {
  if (tg.resize || tg.keyline) continue;
  for (const way of ['left', ...WAYS]) {
    try {
      await fresh();
      const xy = await tg.press();
      const before = await here();
      const n0 = s.posts.length;
      const tabs0 = (await page.tabs()).length;
      await pressWith(way, xy);
      const m = await measure(before, n0, tabs0);
      ground[`${tn}|${way}`] = { sent: m.sent, tabs: m.tabs, field: m.field, selects: m.selects, opens: m.opens, refused: m.refused };
      if (tn === 'a channel message' && way === 'left') ground[`${tn}|${way}`].enter = await enterAfter();
      await page.endHold();
    } catch (e) {
      ground[`${tn}|${way}`] = { na: String(e.message || e).slice(0, 120) };
    }
  }
}
console.log('INFO ground', JSON.stringify(ground));
// A middle press on a link with no layer open opens the link in a new tab
// through the browser, as the Slack app does, and sends slk nothing: the
// ground's expected act, declared here so its cell is never skipped.
const midLink = ground['a link in a message|middle'];
check('with no layer open, a middle press on a link opens its tab and sends slk nothing', !!midLink && !midLink.na && midLink.tabs === 1 && !midLink.sent.length && !midLink.selects, midLink);
const sameAs = (m, g) => g && !g.na && JSON.stringify(m.sent) === JSON.stringify(g.sent) && m.tabs === g.tabs && m.field === g.field && m.selects === g.selects && JSON.stringify(m.opens) === JSON.stringify(g.opens);
// After slk moved the channel the message pressed is the channel's first,
// and selecting it also asks slk for older ones; the rest is the same.
// "selects" is then whether the press selected the message he pressed;
// when that one was selected already (the channel's only message), no
// press can show it, and it is taken as the ground's.
const tookGround = []; // presses whose "selects" was taken from the ground's
const actsAs = (m, g, changed, pressed, was) => {
  if (changed && pressed && was === pressed) tookGround.push(pressed);
  return changed ? sameAs({ ...m, sent: m.sent.filter((t) => t !== 'older'), selects: !pressed ? m.selects : was === pressed ? g?.selects : m.after.selected === pressed }, g) : sameAs(m, g);
};
// enterAfter presses Enter and gives what it sent (enterOn: the messages
// its posts name, declared with ground above, which it fills first).
async function enterAfter() {
  const n = s.posts.length;
  await page.key('Enter');
  await sleep(250);
  await caughtUp();
  enterOn = s.posts.slice(n).filter((p) => !quiet.has(p.type)).map((p) => String(p.message || ''));
  const sent = s.posts.slice(n).filter((p) => !quiet.has(p.type)).map((p) => p.type).sort();
  if (sent.length) dirty = true;
  return sent;
}
const msgAt = (xy) => js(`document.elementFromPoint(${xy[0]}, ${xy[1]})?.closest('article.msg')?.id || ''`);

const rows = [];
const bad = { outcome: [], heard: [], keyline: [], refused: [], falseCause: [], heldDid: [], resize: [], nothing: [], rule: [], esc: [], nextKey: [], enterAfter: [], errors: [] };
let enterCells = 0;
// heard lists the press's events that reached a listener on the document,
// under every layer (the page's own act listeners are on the window).
const underTypes = ['pointerdown', 'mousedown', 'mouseup', 'click', 'auxclick', 'contextmenu'];
const listenUnder = () => js(`(window.__heard = [], window.__listening || (window.__listening = 1, ${JSON.stringify(underTypes)}.forEach((t) => document.addEventListener(t, () => window.__heard.push(t), true))), 0)`);
for (const [li, l] of layers.entries()) {
  if (only && !only.includes(l.name)) continue;
  for (const changed of [false, true]) {
    for (const [ti, [tn, tg]] of Object.entries(targets).entries()) {
      // A press on either box or the bare key line goes every way under
      // every kind; after slk moved the channel, so does one on the
      // channel's message; the other targets the left and one more.
      const ways = tg.resize ? ['left'] : everyWay.has(tn) || (changed && partOf[tn] === 'channel') ? ['left', ...WAYS] : ['left', WAYS[(li + ti) % WAYS.length]];
      for (const way of ways) {
        const r = { layer: l.name, target: tn, changed, way };
        // slk moved the channel: a change his keys must approve. A new
        // message in #kiosk-app changes no part's target (page.js,
        // partsNow), so after it nothing holds, as with nothing changed.
        const slkMoved = changed && !keepsChannel.has(l.name);
        try {
          await fresh();
          await l.open();
          await caughtUp();
          await sleep(120);
          for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
          if (!(await isOpen(l.name))) { r.na = 'did not open'; rows.push(r); continue; }
          if (changed) {
            r.change = keepsChannel.has(l.name) ? 'a new message in #kiosk-app' : 'slk moved to #launches';
            r.firstHold = (await (keepsChannel.has(l.name) ? newMessage() : changeChannel())) > 0;
            if (!(await isOpen(l.name))) { r.na = 'slk\'s change closed it'; rows.push(r); continue; }
          }
          const before = await here();
          r.nothing = before.nothing;
          const n0 = s.posts.length;
          const tabs0 = (await page.tabs()).length;
          let hit = '';
          if (tg.resize) {
            await page.size(760, 900);
            await sleep(300);
            await caughtUp();
            await page.size(1440, 900);
            await sleep(300);
          } else {
            const xy = await clearOfLayer(await tg.press());
            hit = await hitAt(xy);
            if (hit === 'the layer') throw new NA('the layer covers it');
            r.pressed = await msgAt(xy);
            // Where his keys are (keysIn, the ground he chose), and the
            // message the layer was opened for (the one it lies in, or
            // names: data-of), before the press.
            r.keysBefore = await js('JSON.stringify(slk.keysIn())');
            r.openedFor = await js(`(() => { const l = slk.layers.find((x) => x.open() && x.name === ${JSON.stringify(l.name)}); const el = l?.el?.(); return el ? el.closest?.('article.msg')?.id || el.dataset?.of || '' : ''; })()`);
            await listenUnder();
            // After slk moved the channel, a press outside whose part is
            // not approved holds at its start (judged below): it waits the
            // still time, then goes as it is.
            if (slkMoved) {
              await page.untilClickActs(xy);
              page.refusedPress('after slk moved the channel, a press outside may hold at its start');
            }
            await pressWith(way, xy);
          }
          const m = await measure(before, n0, tabs0);
          const { after } = m;
          r.hit = hit;
          r.after = after;
          r.sent = m.sent;
          r.tabs = m.tabs;
          // The window to 760 wide and back: a width that closes the layer
          // (a question about a channel message, which only the thread
          // shows at 760) holds, at the latest at his next key, the banner
          // saying the width closed it, and once the hold ends his keys are
          // in the part the banner names. One that leaves it open holds
          // nothing. Nothing is sent either way.
          if (tg.resize) {
            let now = after;
            if (!now.held && !now.open.includes(l.name)) {
              await page.blankKey();
              await page.ended();
              now = await here();
            }
            const b = await page.banner();
            if (now.open.includes(l.name)) {
              r.outcome = 'stays open';
              if (now.held) bad.resize.push([l.name, changed, 'held with the layer open', b?.text?.slice(0, 160)]);
            } else if (!now.held || !b?.text?.startsWith("Keys held · The page's size changed and closed the ")) {
              bad.resize.push([l.name, changed, now.held ? `held: ${b?.text?.slice(0, 160)}` : 'closed, and his next key held nothing']);
            } else {
              await page.endHold();
              const keys = await js('JSON.parse(slk.keyboardAt())[1].part');
              r.outcome = 'closed, held saying so';
              if (keys !== b.part) bad.resize.push([l.name, changed, `the banner names the ${b.part}, the keys are in the ${keys}`]);
            }
            if (m.sent.length || m.tabs) bad.resize.push([l.name, changed, 'sent', m.sent, m.tabs]);
            throw new CellDone();
          }
          // A hold after the press: with nothing changed, none. After slk moved the channel, a press outside
          // that only closes the layer never holds; one that closes it and
          // acts holds only when the part it lands in is not approved: the
          // hold names that part as it is now, never what was under the
          // layer, the layer stays and nothing is sent, and once he ends
          // it the same press closes the layer and acts. A hold he already
          // ended with his keys in a layer over every part approved them
          // all: no press holds after it.
          if (after.held) {
            const b = await page.banner();
            // A click on the key line's hint that closes the layer is its
            // key (Esc, or ↵ on the no button): it closes the layer
            // and holds as Esc does below, only after slk moved the channel
            // and naming it.
            if (hit === 'the key line' && tg.hint && clicks(way)) {
              if (!slkMoved || b?.part !== 'channel' || after.open.includes(l.name) || m.sent.length || m.tabs) bad.esc.push([l.name, tn, way, changed, 'its hint held', b?.text?.slice(0, 120), after.open]);
              r.outcome = 'acts as its key, and holds as Esc does';
              await page.endHold();
              throw new CellDone();
            }
            const outsideHold = slkMoved && hit === 'outside' && outcome[l.name] === 'closes it and acts' && !(r.firstHold && overEvery(l.name));
            // The hold names the channel's new target ("The channel under
            // it is now #launches."), never what was there before; its
            // cause may be "under" (the coordinator's ruling: it is the
            // hold the first banner promised).
            const named = outsideHold && !/was under/.test(b?.text || '') && / is now #launches/.test(b?.text || '') && JSON.stringify(after.open) === JSON.stringify(before.open) && !m.sent.length && !m.tabs;
            if (!named) bad.falseCause.push([l.name, tn, way, changed, r.firstHold, after.cause, b?.text?.slice(0, 160)]);
            else {
              await page.endHold();
              const n1 = s.posts.length;
              const again = await tg.press();
              const pressed = await msgAt(again);
              const b2 = await here();
              const tabs1 = (await page.tabs()).length;
              await pressWith(way, again);
              const m2 = await measure(b2, n1, tabs1);
              r.again = { held: m2.after.held, open: m2.after.open, selects: m2.selects, field: m2.field };
              // Ending it approved the channel: the same press, whichever the
              // button, closes the layer and does what it does with no layer
              // open, with no third hold.
              const g2 = ground[`${tn}|${way}`];
              if (m2.after.held || m2.after.open.includes(l.name) || (g2 && !g2.na && !actsAs(m2, g2, true, pressed, b2.selected))) bad.falseCause.push([l.name, tn, way, changed, 'pressed again after the hold', m2.after, { sent: m2.sent, tabs: m2.tabs, field: m2.field, selects: m2.selects, opens: m2.opens }, g2]);
              r.outcome = 'held naming its part, then closes and acts';
              throw new CellDone();
            }
          }
          const shut = !after.open.includes(l.name);
          // The key line is no outside: a press on it closes no layer and
          // takes no cursor, and a hint acts as its key (a press that ends
          // in a click).
          if (!after.held && hit === 'the key line') {
            let ok;
            if (tg.hint && clicks(way)) ok = l.name === 'form' || !after.open.includes(before.top);
            else ok = JSON.stringify(after.open) === JSON.stringify(before.open) && !m.sent.length && !m.tabs && (after.nothing ? after.on === before.on : after.inTop);
            r.outcome = ok ? (tg.hint && clicks(way) ? 'acts as its key' : 'nothing') : 'not neutral';
            if (!ok) bad.keyline.push([l.name, tn, way, changed, before, after, m.sent, m.tabs]);
          }
          // A press the page refuses ("The page moved": what it pressed
          // moved under it) closes no layer, sends nothing, and leaves the
          // cursor in the top layer. It meets no way of the outcome check
          // below, which then names the gap.
          if (!after.held && hit === 'outside' && m.refused) {
            const ok = JSON.stringify(after.open) === JSON.stringify(before.open) && !m.sent.length && !m.tabs && (after.nothing ? after.on === before.on : after.inTop);
            r.outcome = ok ? 'refused, the cursor in the layer' : 'refused, not kept';
            if (!ok) bad.refused.push([l.name, tn, way, changed, before, after, m.sent, m.tabs, m.refused]);
          } else if (!after.held && hit === 'outside') {
            const does = outcome[l.name];
            const g = ground[`${tn}|${way}`];
            let ok = true;
            if (does === 'keeps the cursor') ok = !shut && after.inTop && !m.sent.length && !m.tabs;
            else if (does === 'closes it') ok = shut && !m.sent.length && !m.tabs && !m.field && after.selected === before.selected;
            else if (does === 'closes it and acts') {
              ok = shut && (way !== 'left' || ((!tg.field || m.field === tn) && (tg.acts !== 'selects it' || !!after.selected)));
              // As the same press with no layer open, whichever the button,
              // after slk moved the channel too.
              if (ok) ok = !g || g.na ? ok : actsAs(m, g, changed, r.pressed, before.selected);
            }
            // A kind with no row of outsidePress: the page's listener stops
            // the press and closes nothing.
            else ok = false;
            r.outcome = ok ? does : `not as declared (${does})`;
            if (!ok) bad.outcome.push([l.name, tn, way, changed, does, { after, sent: m.sent, tabs: m.tabs, field: m.field, opens: m.opens }, g]);
            // One that does not act is stopped at its pointerdown: no
            // listener under the layer hears any of its events.
            const heard = does === 'closes it and acts' ? [] : await js('window.__heard.slice()');
            if (heard.length) bad.heard.push([l.name, tn, way, changed, does, heard]);
          }
          if (after.held) {
            // A held press does nothing, everywhere: once the hold ends, the
            // same layers are open over the same target; and a layer that
            // draws nothing has its prompt back on the key line and the
            // cursor where it was.
            await page.endHold();
            const ended = await here();
            if (JSON.stringify(ended.open) !== JSON.stringify(before.open) || ended.target !== before.target || m.sent.length || m.tabs) bad.heldDid.push([l.name, tn, way, changed, before, ended, m.sent, m.tabs]);
            if (before.nothing && (!ended.prompt || ended.on !== before.on)) bad.nothing.push([l.name, tn, way, changed, before, ended]);
            r.heldNothing = true;
          }
          const settled = await here();
          if (settled.top && settled.drawn && !settled.inTop && !settled.held) bad.rule.push([l.name, tn, way, changed, settled]);
          // With nothing changed, or only a new message, his next key
          // after the press holds
          // nothing: what the press did is his (a key of his own, which
          // every layer lets by).
          if (!slkMoved && !settled.held && !tg.resize) {
            await page.blankKey();
            await page.ended();
            if (await js('slk.holding()')) {
              bad.nextKey.push([l.name, tn, way, (await page.banner())?.text?.slice(0, 120)]);
              await page.endHold();
            }
          }
          if (settled.top && settled.nothing && !settled.held && !settled.prompt) bad.nothing.push([l.name, tn, way, changed, before, settled]);
          // One Esc closes the top layer, and holds nothing.
          if (settled.top && !settled.held) {
            const top = settled.top;
            await page.key('Escape');
            await sleep(150);
            await caughtUp();
            const e = await here();
            if (top !== 'form' && e.open.includes(top)) bad.esc.push([l.name, tn, way, changed, 'still open', e]);
            // After slk moved the channel, his keys coming back there as the
            // layer closes hold, naming it; nothing else holds.
            if (e.held) {
              const b = await page.banner();
              if (!slkMoved || b?.part !== 'channel') bad.esc.push([l.name, tn, way, changed, 'held', b?.text?.slice(0, 120)]);
              await page.endHold();
            }
          }
          // His left press on another message closed the layer, by the
          // layer's row of outsidePress. One that closes it and acts: his
          // keys are where that press put them, never back on the layer's
          // opener, and his next Enter does what it does after the same
          // press with no layer open, on the message he pressed, or
          // nothing. One that only closes it (as a click outside a menu in
          // the Slack app only dismisses it): his keys are where they were,
          // in the same column on the same place, so his next Enter acts as
          // with the layer never opened, and never on a message the layer
          // was opened for.
          if (tn === 'a channel message' && way === 'left' && hit === 'outside' && shut && !after.held && !m.refused && !slkMoved) {
            enterCells++;
            const selected = (await here()).selected;
            const keysAfter = await js('JSON.stringify(slk.keysIn())');
            const column = await js('JSON.parse(slk.keyboardAt())[1].part');
            const enter = await enterAfter();
            const g = ground[`${tn}|${way}`];
            const onOpened = !!r.openedFor && enterOn.some((ts) => ts && r.openedFor.endsWith(ts));
            const ok = outcome[l.name] === 'closes it'
              ? keysAfter === r.keysBefore && column === JSON.parse(keysAfter || 'null')?.part && !onOpened
              : !enter.length || (JSON.stringify(enter) === JSON.stringify(g?.enter) && selected === r.pressed);
            if (!ok) bad.enterAfter.push([l.name, outcome[l.name], changed, `pressed ${r.pressed}`, `selected ${selected}`, `keys ${r.keysBefore} -> ${keysAfter}, slk's column ${column}`, `opened for ${r.openedFor || 'no message'}`, `Enter sent ${JSON.stringify(enter)} on ${JSON.stringify(enterOn)}`, `with no layer ${JSON.stringify(g?.enter)}`]);
          }
        } catch (e) {
          if (e instanceof CellDone) { /* checked */ } else if (e instanceof NA) r.na = e.message;
          else { r.error = String(e).slice(0, 200); bad.errors.push([l.name, tn, way, changed, r.error]); }
        }
        rows.push(r);
        console.log('INFO', JSON.stringify(r).slice(0, 400));
        await page.endHold();
      }
    }
  }
}
// The title field's own cells (pinned-rename, in the t3 look). It is the
// one layer that acts on no ground part and that a press outside closes
// and acts on: a hold he ended in it approved nothing under it, so its
// press outside is judged at its start by the ground his keys go back to
// where the press takes them nowhere (page.js, holdUnapprovedPress). The
// cells above hold that for the channel list's empty ground. Here, after
// slk moved to #launches and with a title typed in the field:
//   another row of the channel list  the click replaces the conversation:
//       it holds nothing, the field closes, one open-conversation goes
//   another row of the pinned sidebar  outside every column: it holds
//       before it acts, naming #launches; the field stays open with what
//       he typed and nothing is sent; once the hold ends the same click
//       closes the field and opens the row's thread, and holds nothing
const rename = layers.find((l) => l.name === 'pinned-rename');
if (rename && (!only || only.includes('pinned-rename'))) {
  const TYPED = 'Receipts at Dockside, second look';
  const typed = () => js("document.querySelector('.pn-rename')?.value ?? null");
  const stage = async () => {
    await fresh();
    await rename.open();
    await caughtUp();
    await sleep(120);
    for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
    await page.type(TYPED);
    await changeChannel();
    return { open: await isOpen('pinned-rename'), typed: await typed() };
  };
  const click = async (xy) => {
    const n0 = s.posts.length;
    await page.untilClickActs(xy);
    page.refusedPress('after slk moved the channel, a press outside may hold at its start');
    await page.mouse(xy[0], xy[1], true);
    await sleep(200);
    await caughtUp();
    const held = await js('slk.holding()');
    return { held, banner: held ? (await page.banner())?.text?.slice(0, 160) || '' : '', open: await isOpen('pinned-rename'), typed: await typed(), sent: s.posts.slice(n0).filter((p) => !quiet.has(p.type)).map((p) => p.type).sort() };
  };
  try {
    const staged = await stage();
    const got = await click(await at('#list button.lrow:not([aria-current])'));
    if (got.held) await page.endHold();
    check('the title field, after slk moved to #launches: a left click on another row of the channel list holds nothing, closes the field and opens that conversation, as with no field open', staged.open && staged.typed === TYPED && !got.held && !got.open && JSON.stringify(got.sent) === '["open-conversation"]', { staged, got });
  } catch (e) {
    check('the title field, after slk moved to #launches: a left click on another row of the channel list (the cell ran)', false, String(e?.message || e).slice(0, 300));
  }
  try {
    const staged = await stage();
    // A row of the sidebar the field does not cover, at a point on no
    // button of it.
    const xy = await js(`(() => { const b = slk.top()?.el?.()?.getBoundingClientRect(); for (const r of [...document.querySelectorAll('#pinned .pn-row')].reverse()) { const q = r.getBoundingClientRect(); if (!q.height || (b && q.top < b.bottom + 8 && q.bottom > b.top - 8)) continue; const x = Math.round(q.left + 40), y = Math.round(q.top + q.height / 2); const e = document.elementFromPoint(x, y); if (e && r.contains(e) && !e.closest('button')) return [x, y]; } return null; })()`);
    if (!xy) throw new Error('no row of the pinned sidebar is clear of the field');
    const first = await click(xy);
    check('the title field, after slk moved to #launches: a left click on another row of the pinned sidebar, outside every column, holds before it acts and names #launches as it is now; the field stays open with what he typed, and nothing is sent', staged.open && staged.typed === TYPED && first.held && / is now #launches/.test(first.banner) && !/was under/.test(first.banner) && first.open && first.typed === TYPED && !first.sent.length, { staged, first });
    if (first.held) await page.endHold();
    const again = await click(xy);
    if (again.held) await page.endHold();
    check('once he ends that hold, the same click closes the field and opens the row\'s thread, and holds nothing', !again.held && !again.open && JSON.stringify(again.sent) === '["open-pinned-thread"]', { again });
  } catch (e) {
    check('the title field, after slk moved to #launches: a left click on another row of the pinned sidebar (the cell ran)', false, String(e?.message || e).slice(0, 300));
  }
}
const ran = rows.filter((r) => !r.na && !r.error);
const outside = ran.filter((r) => r.hit === 'outside' && r.outcome && !r.outcome.startsWith('refused'));
const refusedCells = ran.filter((r) => r.outcome?.startsWith('refused'));
const kinds = new Set(outside.map((r) => r.layer));
// Every target outside meets every way across the kinds; a kind whose
// layer covers most targets (a panel's shade) meets fewer, listed.
const gaps = (key, names) => names.flatMap((k) => ['left', ...WAYS].filter((w) => !outside.some((r) => r[key] === k && r.way === w)).map((w) => `${k} never met ${w}`));
const wayGaps = gaps('target', [...new Set(outside.map((r) => r.target))]);
check(`every layer kind's press outside it does what outsidePress declares, whichever the button (${outside.length} presses outside, ${kinds.size} kinds, ${ran.filter((r) => r.way !== 'left').length} by a way not the left button)`, !bad.outcome.length && (only || (kinds.size >= 20 && !wayGaps.length)), { bad: bad.outcome.slice(0, 10), wayGaps });
check('a press outside that does not act reaches no listener under the layer (no pointerdown, mousedown, mouseup, click, auxclick or contextmenu on the document)', !bad.heard.length, bad.heard.slice(0, 10));
// With no layer open the page moves nothing under any press: a box
// keeps its shape until the press ends (slk.afterPress), so a right
// press on it is no refused press.
const groundRefused = Object.entries(ground).filter(([, g]) => g.refused).map(([k]) => k);
check('with no layer open, no press of any way on any target is refused ("The page moved")', !groundRefused.length, groundRefused);
// A box keeps its shape until the press ends (slk.afterPress) under a
// layer too: no press of any way on it is refused.
const boxCells = ran.filter((r) => r.target.endsWith(' box') && r.hit === 'outside');
const boxRefused = boxCells.filter((r) => r.outcome?.startsWith('refused'));
const boxKinds = new Set(boxCells.map((r) => r.layer));
const boxGaps = [...new Set(boxCells.map((r) => r.layer))].flatMap((k) => ["the channel's box", "the thread's reply box"].flatMap((b) => ['left', ...WAYS].filter((w) => !boxCells.some((r) => r.layer === k && r.target === b && r.way === w)).map((w) => `${k}: ${b} never met ${w}`)));
check(`a press of any way on the channel's box or the reply box is never refused, under any layer kind (${boxCells.length} presses, ${boxKinds.size} kinds; where a layer covers a box, listed)`, !boxRefused.length && (only || boxKinds.size >= 15), { refused: boxRefused.map((r) => [r.layer, r.target, r.way, r.changed]).slice(0, 20), notMet: boxGaps.slice(0, 40) });
console.log('INFO box presses not met (a layer covers the box)', JSON.stringify(boxGaps));
check('a press on the key line closes no layer and takes no cursor, and a press that clicks its hint that closes the layer acts as its key', !bad.keyline.length && ran.some((r) => r.outcome === 'acts as its key') && ran.some((r) => r.target === 'the key line' && r.outcome === 'nothing'), bad.keyline.slice(0, 10));
check(`a press the page refuses, as it refuses it with no layer open, closes no layer, sends nothing and leaves the cursor in the top layer (${refusedCells.length} cells: ${[...new Set(refusedCells.map((r) => `${r.target} | ${r.way}`))].join('; ') || 'none'})`, !bad.refused.length, bad.refused.slice(0, 10));
check('no hold names a change when only his cursor moved: a press outside that only closes the layer never holds; one that closes it and acts holds only naming the part it lands in as it is now (never what was under the layer), and again after that hold closes and acts; none holds after a hold he ended in a layer over every part', !bad.falseCause.length, bad.falseCause.slice(0, 10));
check('a press that held does nothing: when the hold ends the same layers are open over the same target, nothing sent and no tab', !bad.heldDid.length, bad.heldDid.slice(0, 10));
// The t3 look at 760 keeps the column his keys are in on screen, so no
// layer closes there and every one stays open (layers-resize-held.mjs
// walks the closing, in the slk look); the slk look closes some.
const resized = rows.filter((r) => r.target === 'the window to 760 wide and back' && !r.na && !r.error);
const closedByWidth = resized.filter((r) => r.outcome === 'closed, held saying so');
check(`the window to 760 wide and back: a width that closes the layer holds, saying the page's size changed and closed it, with his keys where the banner names once the hold ends; one that leaves it open holds nothing; nothing is sent (${resized.length} cells, ${closedByWidth.length} closed it; in the t3 look none does)`, !bad.resize.length && (only || (t3 ? resized.length > 0 && !closedByWidth.length : closedByWidth.length > 0)), bad.resize.slice(0, 10));
check(`a layer that draws nothing keeps its key line prompt and the cursor where it was, through a hold too (${ran.filter((r) => r.nothing).length} cells, ${ran.filter((r) => r.nothing && r.heldNothing).length} through a hold)`, !bad.nothing.length, bad.nothing.slice(0, 10));
check('after each press and each hold it raised, a layer still open has the cursor', !bad.rule.length, bad.rule.slice(0, 10));
check('one Esc then closes the top layer and holds nothing', !bad.esc.length, bad.esc.slice(0, 10));
check('with nothing changed, or after only a new message in #kiosk-app, his next key after a press outside holds nothing', !bad.nextKey.length, bad.nextKey.slice(0, 10));
check(`a left press on another message that closed the layer: after one that closes it and acts, his next Enter acts on the message he pressed, as with no layer open, or does nothing, never on the layer's opener; after one that only closes it, his keys are where they were and his Enter never acts on a message the layer was opened for (${enterCells} cells)`, !bad.enterAfter.length && (only || enterCells >= 10), bad.enterAfter.slice(0, 10));
check(`no cell errors (${ran.length} ran)`, !bad.errors.length && (only || ran.length >= 200), bad.errors.slice(0, 10));
check('(listed for reading) the ways a kind never met outside it', true, gaps('layer', [...kinds]));
// The cells that may not run, each with its reason; any other cell that
// did not run fails. A generated check never skips in silence.
const mayNotRun = [
  { why: "the layer's shade covers the target: a press there is a press on the layer", is: (r) => r.na === 'the layer covers it' },
  { why: "the Drafts view or the App Home takes the channel's column: no channel message, link or box to press", is: (r) => (r.layer === 'view-question' || r.layer === 'apphome-confirm') && /^nothing at #col-chan /.test(r.na) },
  { why: "the thread view, where the Claude Code panel is, shows no channel column and no channel list", is: (r) => r.layer === 'session-option' && (/^nothing at #col-chan /.test(r.na) || r.na === 'no point in the channel list') },
];
const notRun = rows.filter((r) => r.na);
const unlisted = notRun.filter((r) => !mayNotRun.some((x) => x.is(r)));
const said = (r) => `${r.layer} | ${r.target} | ${r.way} | ${r.change || 'nothing changed'} | ${r.na}`;
check(`every cell ran or is on the list of cells that may not run (${rows.length} meant, ${rows.length - notRun.length} ran, ${notRun.length} did not run: ${mayNotRun.map((x) => `${notRun.filter((r) => x.is(r)).length} as ${x.why}`).join('; ')})`, !unlisted.length, unlisted.map(said));
check(`(listed for reading) presses on a message selected already, whose "selects" is the ground's: ${tookGround.length}`, true, tookGround);
check('(listed for reading) cells not run, and why', true, notRun.map(said));
done();
