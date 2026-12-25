// A key of his while his button is down ends the press's landing, as its
// release would (page.js, keyEndsPress). From the channel box and from the
// reply box he presses down on the other column (its box, a message's
// text, its header), presses a key (j, i, a letter, Enter with text in his
// box) and lets go:
// - down on the other box: the press lands in that box, slk's keyboard is
//   in its column, and the key goes into that box;
// - down on a message's text or the header: his keys land in the column
//   he pressed in, and the key acts there, never in the column he left;
// - in none of them does the page hold (slk sent nothing), nothing he
//   typed in his box is sent, and the release lands nothing more.
// And every key that acts on a message, down on a message's text of the
// other column, against a click there and the key (below).
// And down on a button of the other column, whose mousedown the page
// prevents: the key is its own act in his box, and the button's click
// runs at the release (its menu or list opens).
// And a modifier alone (Cmd, Shift, Ctrl, Alt, and Caps Lock down and up
// in the press), on each kind of target (the box, a message's text, the
// header, a button, a link): down and up while the button is down, held
// over the whole press (a Cmd+click, a Shift+click), or down in the press
// and up after its release. It is no act, so the press lands at its
// release as a plain click there does, nothing holds, and a click on a
// link is left to the browser as a plain one is; Cmd then c (the chord's
// key is the act) holds nothing either. And a key he held
// since before the press, repeating while the button is down: a repeat
// ends nothing and cuts nothing, so the press lands at its release as a
// plain click does (slk's keyboard follows the cursor into the box).
// Invented content.
import { check, page, reset, caughtUp } from './holdwalk/table.mjs';
import { state, s, js, sel, until, P } from './layers/setup.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { done, sleep, deadlineIn, assets } from './lib.mjs';

deadlineIn(1_500_000);
state.refuse = () => false;
const CHAN_BOX = '#col-chan textarea';
// draft-preview: a box's ask of how its text will read, a read (box.js
// asks as he types, one ask at a time, so the ask for a text can be
// posted two seconds after he typed it, inside a later cell's press).
const quiet = ['seen', 'look', 'typing', 'read', 'draft-preview'];
const posts = (n) => s.posts.slice(n).filter((p) => !quiet.includes(p.type)).map((p) => `${p.type} ${JSON.stringify(p.text ?? p.emoji ?? '')}`);
// What he typed in his box, sent: his key acted in the column he left.
const sentHis = (n) => posts(n).filter((p) => /^(send|reply) /.test(p));
const now = () => js(`JSON.stringify({
  held: slk.holding(), banner: document.getElementById('held')?.hidden === false ? document.getElementById('held').textContent.replace(/\\s+/g, ' ').trim().slice(0, 120) : '',
  cursor: document.activeElement === document.getElementById('box') ? 'reply box' : document.activeElement === document.querySelector(${JSON.stringify(CHAN_BOX)}) ? 'channel box' : document.activeElement === document.body ? 'body' : document.activeElement?.tagName,
  col: slk.list?.active() ? 'list' : slk.col?.id || '',
  layers: slk.layers.filter((l) => l.open()).map((l) => l.name),
  replyBox: document.getElementById('box').value, chanBox: document.querySelector(${JSON.stringify(CHAN_BOX)}).value,
  selThread: document.querySelector('#thread .msg.sel')?.id || '', selChan: document.querySelector('#channel .msg.sel')?.id || '',
})`).then(JSON.parse);
// center is a point of the first element matching q that shows there,
// in the window (the thread's root can sit above it).
const center = (q) => js(`(() => { for (const e of document.querySelectorAll(${JSON.stringify(q)})) { const r = e.getBoundingClientRect(); const x = Math.round(r.left + Math.min(20, r.width / 2)), y = Math.round(r.top + r.height / 2); if (r.width && y > 0 && y < innerHeight && e.contains(document.elementFromPoint(x, y))) return [x, y]; } return null; })()`);
const starts = {
  'channel box': { col: 'channel', other: 'thread', enter: async () => { await page.asReader("(slk.list?.active() && slk.list.leave(), slk.focusColumn(document.getElementById('channel')), 0)"); await page.endHold(); await page.click(CHAN_BOX); } },
  'reply box': { col: 'thread', other: 'channel', enter: async () => { await sel(`m-${P}`); await page.key('i'); await until(() => js("document.activeElement?.id === 'box'"), 800); } },
};
const downs = {
  'the other box': (o) => (o === 'thread' ? ['#box'] : [CHAN_BOX]),
  "the other column's message text": (o) => (o === 'thread' ? ['#thread .msg .body p'] : ['#channel [id="c-5.0"] .body p', '#channel .msg .body p']),
  "the other column's header": (o) => (o === 'thread' ? ['#head h2', '#head'] : ['#chan-head h2', '#chan-head']),
};
const keys = { j: 'j', i: 'i', 'a letter': 'x', 'Enter (text in his box)': 'Enter' };
// The key t zooms the thread over the channel, and the reset keeps the
// zoom: he takes it off first.
// pick, when given, is a message of the other column he selects first, so
// that column's selection is on another message than the one he presses;
// 'none thread' or 'none channel' leaves that column with no selection,
// as when its selected message left it (select.js lets it go).
async function begin(sn, typed, pick = '') {
  await reset({ thread: true });
  if (await js("document.getElementById('frame').classList.contains('thread-zoom')")) {
    await page.click('#head button.zoom');
    await sleep(150);
    await page.endHold();
  }
  // Letting the selection go runs as his act (asReader), as sel does: run
  // by no act of his, the page would hold on it.
  if (pick.startsWith('none ')) await page.asReader(`(picked.delete(document.querySelector(${JSON.stringify(pick === 'none thread' ? '#thread article.msg' : '#channel article.msg')}).closest('.stream-in')), redrawSelection(), 0)`);
  else if (pick) await sel(pick);
  if (pick) {
    await caughtUp();
    await page.endHold();
  }
  await starts[sn].enter();
  if (!(await js(`document.activeElement === document.querySelector(${JSON.stringify(sn === 'channel box' ? CHAN_BOX : '#box')})`))) throw new Error(`the start did not put the cursor in the ${sn}: ${JSON.stringify(await now())}`);
  await caughtUp();
  await page.endHold();
  if (typed) await page.type('on it');
  await sleep(150);
}
// pressKeyRelease presses down on the first of qs that shows, presses
// key (a key's name, or a function that presses it) and lets go. With
// drawn it lets go only once the page has drawn a commit slk made after
// the key (slk's answer to what the key posted), so the press spans a
// redraw of the marks; its third value says whether one came.
async function pressKeyRelease(qs, key, drawn = false) {
  let xy = null;
  for (const q of qs) xy ||= await center(q);
  if (!xy) throw new Error('nothing at ' + qs.join(', '));
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: xy[0], y: xy[1] });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: xy[0], y: xy[1], button: 'left', clickCount: 1 });
  await sleep(60);
  const v = s.version;
  if (typeof key === 'function') await key();
  else await page.key(key);
  const drew = drawn && (await until(() => s.version > v, 3000)) && (await until(() => js(`version >= ${s.version}`), 3000));
  await sleep(150);
  const atKey = await now();
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: xy[0], y: xy[1], button: 'left', clickCount: 1 });
  await sleep(250);
  await caughtUp();
  return [atKey, await now(), drew];
}

const bad = [];
let cells = 0;
for (const [sn, st] of Object.entries(starts)) {
  for (const [dn, qs] of Object.entries(downs)) {
    for (const [kn, key] of Object.entries(keys)) {
      const cell = `${sn}, down on ${dn}, ${kn}`;
      try {
        await begin(sn, key === 'Enter');
        const was = await now();
        const n = s.posts.length;
        const [k, up] = await pressKeyRelease(qs(st.other), key);
        cells++;
        const why = [];
        if (k.held || up.held) why.push(`it holds: ${k.banner || up.banner}`);
        if (sentHis(n).length) why.push(`sent from his box: ${sentHis(n).join('; ')}`);
        if (up.col !== st.other) why.push(`slk's keyboard is in the ${up.col}, not the ${st.other} he pressed in`);
        // The release lands nothing more: what the key left stands.
        if (up.cursor !== k.cursor || up.selThread !== k.selThread || up.selChan !== k.selChan) why.push(`the release moved ${JSON.stringify(k)} to ${JSON.stringify(up)}`);
        const hisBox = sn === 'channel box' ? 'chanBox' : 'replyBox';
        const otherBox = sn === 'channel box' ? 'replyBox' : 'chanBox';
        if (up[hisBox] !== was[hisBox]) why.push(`his box changed: ${JSON.stringify(was[hisBox])} to ${JSON.stringify(up[hisBox])}`);
        if (dn === 'the other box') {
          const otherName = sn === 'channel box' ? 'reply box' : 'channel box';
          if (up.cursor !== otherName) why.push(`the cursor is on ${up.cursor}, not in the ${otherName} he pressed in`);
          const typed = key === 'Enter' ? '' : key;
          if (up[otherBox] !== was[otherBox] + typed) why.push(`the ${otherName} holds ${JSON.stringify(up[otherBox])}, where his key gives ${JSON.stringify(was[otherBox] + typed)}`);
        } else {
          // The key acted in the column he pressed in: i opens its box; j
          // and the rest leave the cursor off his box.
          const otherName = sn === 'channel box' ? 'reply box' : 'channel box';
          if (key === 'i' ? up.cursor !== otherName : up.cursor === sn) why.push(`after ${kn} the cursor is on ${up.cursor}`);
        }
        if (why.length) bad.push([cell, ...why]);
      } catch (e) {
        bad.push([cell, String(e).slice(0, 200)]);
      }
      await page.endHold();
    }
  }
}
check(`a key while his button is down on the other column lands the press first, and acts where it landed: ${cells} cells`, !bad.length && cells === 24, bad);

// Down on a button of the other column (the page prevents its mousedown,
// so the cursor stays in his box): the letter goes into his box, nothing
// holds, and the button's click runs at the release (its menu opens).
// The button is the ⋯ of the other column's header, and the release
// waits for the page to draw slk's answer to the letter (the box's ask
// of how its text will read, its draft): the redraw of the marks that
// follows every commit leaves the header's buttons in place (header.js),
// where it took each out and put it back and the browser gave the
// release no click.
const buttonBad = [];
for (const [sn, st] of Object.entries(starts)) {
  const q = st.other === 'thread' ? '#head button.cmd-more' : '#chan-head button.cmd-more';
  try {
    await begin(sn, false);
    if (!(await center(q))) { buttonBad.push([sn, `no button at ${q}`]); continue; }
    const was = await now();
    const n = s.posts.length;
    const [k, up, drew] = await pressKeyRelease([q], 'x', true);
    const hisBox = sn === 'channel box' ? 'chanBox' : 'replyBox';
    const why = [];
    if (!drew) why.push('the page drew no commit of slk\'s while his button was down: the press spanned no redraw');
    if (k.held || up.held) why.push(`it holds: ${k.banner || up.banner}`);
    if (k[hisBox] !== was[hisBox] + 'x') why.push(`the letter did not go into his box: ${JSON.stringify(k[hisBox])}`);
    if (k.cursor !== sn) why.push(`at the key the cursor is on ${k.cursor}`);
    if (!up.layers.length) why.push(`the button's click did not run at the release: ${JSON.stringify(up)}`);
    if (sentHis(n).length) why.push(`sent from his box: ${sentHis(n).join('; ')}`);
    if (why.length) buttonBad.push([sn, ...why]);
  } catch (e) {
    buttonBad.push([sn, String(e).slice(0, 200)]);
  }
  await page.endHold();
  await page.key('Escape');
}
check("a key while his button is down on a button of the other column is its own act in his box, and the button's click runs at the release", !buttonBad.length, buttonBad);
// Every key that acts on a message, after a press on a message's text of
// the other column: down, the key, then up acts on what a click at that
// point and then the key acts on (the message pressed on, selected by the
// click's own rule, select.js slk.pressSelects), never on the column's
// old selection. From each box, on a message that is not its column's
// selected one. A load of older messages is the column scrolled to its
// top, which the press may do before the click does: it acts on no
// message.
const quietTypes = [...quiet, 'draft', 'older'];
// inView brings the message of q to the middle of its column when no
// point of it shows, and waits the page's still time, as he would scroll
// to it and look first: the cell before may have left it out of view (t
// zooms the thread, and the channel comes back from a zoom at its newest).
let broughtIntoView = 0;
const inView = async (q) => {
  if (await center(q)) return;
  await js(`(document.querySelector(${JSON.stringify(q)})?.closest('article.msg')?.scrollIntoView({ block: 'center' }), 0)`);
  await sleep(500);
  broughtIntoView++;
};
const actedOn = async (n) => JSON.stringify({
  posts: s.posts.slice(n).filter((p) => !quietTypes.includes(p.type)).map((p) => `${p.type} ${p.message || p.ts || ''}`),
  layers: await js("slk.layers.filter((l) => l.open()).map((l) => l.name + ' ' + (l.target?.()?.id || ''))"),
  held: await js('slk.holding()'),
  sel: await js("[document.querySelector('#thread .msg.sel')?.id || '', document.querySelector('#channel .msg.sel')?.id || '', slk.col?.id || '']"),
});
const tidy = async () => {
  for (let i = 0; i < 3 && ((await js('slk.holding()')) || (await js('slk.layers.some((l) => l.open())'))); i++) { await page.endHold(); await page.key('Escape'); await sleep(150); }
};
// Each start three times: with the other column's selection where the
// start leaves it, on another message (the channel's on c-6.0, whose own
// link preview x would remove; the thread's on its root), so a key that
// kept the old selection would act on that one, and on none.
const msgKeyBad = [];
let msgKeyCells = 0;
for (const [sn, st, pick] of Object.entries(starts).flatMap(([sn, st]) => [[sn, st, ''], [sn, st, st.other === 'thread' ? `m-${P}` : 'c-6.0'], [sn, st, `none ${st.other}`]])) {
  const msgs = st.other === 'thread' ? '#thread article.msg:not(.sel) .body p' : '#channel [id="c-5.0"]:not(.sel) .body p, #channel article.msg:not(.sel) .body p';
  const sn0 = pick.startsWith('none ') ? `${sn}, no selection in the other column` : pick ? `${sn}, the other column's selection on ${pick}` : sn;
  try {
    await begin(sn, false, pick);
  } catch (e) {
    msgKeyBad.push([sn0, String(e).slice(0, 200)]);
    continue;
  }
  const pickHeld = pick.startsWith('none ') ? !(await js(`!!document.querySelector(${JSON.stringify(`#${st.other} .msg.sel`)})`)) : pick ? await js(`document.getElementById(${JSON.stringify(pick)})?.classList.contains('sel') || false`) : true;
  if (!pickHeld) { msgKeyBad.push([sn0, `the start took the other column's selection off ${pick}`]); continue; }
  const target = await js(`(() => { for (const p of document.querySelectorAll(${JSON.stringify(msgs)})) { const r = p.getBoundingClientRect(); const x = Math.round(r.left + Math.min(20, r.width / 2)), y = Math.round(r.top + r.height / 2); if (r.width && y > 0 && y < innerHeight && p.contains(document.elementFromPoint(x, y))) return p.closest('article.msg').id; } return ''; })()`);
  if (!target) { msgKeyBad.push([sn0, 'no message of the other column shows']); continue; }
  const keys = await js(`[...new Set(slk.actions.filter((a) => typeof a.key === 'string' && a.key.length && !a.key.includes(' ') && a.applies?.(slk.message(document.getElementById(${JSON.stringify(target)})))).map((a) => a.key))]`);
  const q = `[id="${target}"] .body p`;
  for (const k of keys) {
    const cell = `${sn0}, down on ${target}, ${k}`;
    try {
      await begin(sn, false, pick);
      await inView(q);
      let n = s.posts.length;
      await pressKeyRelease([q], k);
      await sleep(150);
      const pressed = await actedOn(n);
      await tidy();
      await begin(sn, false, pick);
      await inView(q);
      n = s.posts.length;
      const xy = await center(q);
      await page.mouse(xy[0], xy[1], true);
      await sleep(150);
      await page.key(k);
      await sleep(250);
      await caughtUp();
      const clicked = await actedOn(n);
      msgKeyCells++;
      if (pressed !== clicked) msgKeyBad.push([cell, `down, ${k}, up: ${pressed}`, `a click, then ${k}: ${clicked}`]);
    } catch (e) {
      msgKeyBad.push([cell, String(e).slice(0, 200)]);
    }
    await tidy();
  }
}
check(`every key that acts on a message, while his button is down on a message of the other column, acts on what a click there and the key act on, with that column's selection where the start leaves it, on another message, or on none (${msgKeyCells} keys and starts; ${broughtIntoView} times its message was out of view after the start and was brought into view first)`, !msgKeyBad.length && msgKeyCells >= 30, msgKeyBad);
// What inView above works around, as a cell of its own: the thread zoom
// and back keeps his place in the channel. He reads the channel away
// from its newest message, zooms the thread (t) and leaves the zoom (t):
// the message he read is where it was. (Known to fail until K3: the
// channel comes back at its newest.)
{
  await reset({ thread: true });
  const first = await js("document.querySelector('#channel article.msg')?.id || ''");
  await sel(first);
  await caughtUp();
  await page.endHold();
  const place = () => js(`(() => { const s = document.getElementById('chan-stream'); const m = document.getElementById(${JSON.stringify(first)}); return { top: Math.round(m?.getBoundingClientRect().top ?? -1), newest: s.scrollTop + s.clientHeight >= s.scrollHeight - 4 }; })()`);
  const before = await place();
  await sel(`m-${P}`);
  await caughtUp();
  await page.endHold();
  await page.key('t');
  await sleep(300);
  const zoomed = await js("document.getElementById('frame').classList.contains('thread-zoom')");
  await page.key('t');
  await sleep(300);
  await caughtUp();
  const after = await place();
  check('the thread zoom and back keeps his place in the channel: the message he read away from the newest is where it was (K3)', zoomed && !before.newest && after.top === before.top && !after.newest, { first, before, zoomed, after });
}

// A modifier alone, and a key held since before the press, against a
// plain click on the same place from the same start.
const mods = { Cmd: ['Meta', 'MetaLeft', 91, 4], Shift: ['Shift', 'ShiftLeft', 16, 8], Ctrl: ['Control', 'ControlLeft', 17, 2], Alt: ['Alt', 'AltLeft', 18, 1], 'Caps Lock': ['CapsLock', 'CapsLock', 20, 0] };
const modKey = ([key, code, vk, bit]) => async () => {
  await page.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, modifiers: bit });
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk });
};
const cmdC = async () => {
  await page.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Meta', code: 'MetaLeft', windowsVirtualKeyCode: 91, modifiers: 4 });
  await page.key('c', { meta: true });
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Meta', code: 'MetaLeft', windowsVirtualKeyCode: 91 });
};
// held: x went down in his box before the press, and repeats while the
// button is down; it comes up after the release.
const heldX = { key: 'x', code: 'KeyX', windowsVirtualKeyCode: 88 };
const landed = (o) => JSON.stringify({ held: o.held, cursor: o.cursor, col: o.col, layers: o.layers, replyBox: o.replyBox, chanBox: o.chanBox, selThread: o.selThread, selChan: o.selChan });
const targets = {
  ...downs,
  "a button of the other column": (o) => (o === 'thread' ? ['#head button.cmd-more'] : ['#channel [id="c-5.0"] .acts button[data-action="react"]']),
  "a link in the other column's message": (o) => (o === 'thread' ? ['#thread a[href^="https://tiles.example"]'] : ['#channel [id="c-6.0"] a[href^="https://notes.example"]']),
};
// A modifier held over the whole press (Cmd+click, Shift+click), or down
// in the press and up after its release: the mouse events carry its bit,
// as the browser's do.
const modWay = ([key, code, vk, bit], held) => async (xy) => {
  const kd = { type: 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, modifiers: bit };
  const ku = { type: 'keyUp', key, code, windowsVirtualKeyCode: vk };
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: xy[0], y: xy[1] });
  if (held) await page.cdp('Input.dispatchKeyEvent', kd);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: xy[0], y: xy[1], button: 'left', clickCount: 1, modifiers: held ? bit : 0 });
  await sleep(60);
  if (!held) await page.cdp('Input.dispatchKeyEvent', kd);
  await sleep(100);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: xy[0], y: xy[1], button: 'left', clickCount: 1, modifiers: bit });
  await sleep(60);
  await page.cdp('Input.dispatchKeyEvent', ku);
  await sleep(250);
  await caughtUp();
};
// linkClicks is what the browser was left to do with each click on a
// link: whether the page prevented its default (the browser then opens
// nothing), seen after every listener of the page. The check then stops
// it itself, so no tab opens and the page keeps the browser's focus. A
// reload takes the watch away: each start puts it back.
const watchLinks = () => js(`(window.__linkClicks || (window.__linkClicks = [], addEventListener('click', (e) => { const a = e.target.closest?.('a[href]'); if (!a) return; window.__linkClicks.push({ href: a.getAttribute('href'), prevented: e.defaultPrevented }); e.preventDefault(); })), 0)`);
const macCtrl = process.platform === 'darwin';
const linkClicks = () => js('JSON.stringify((window.__linkClicks || []).splice(0))');
const modBad = [];
let modCells = 0;
for (const [sn, st] of Object.entries(starts)) {
  for (const [dn, qs] of Object.entries(targets)) {
    const prep = async () => {
      await begin(sn, false);
      if (dn.startsWith('a button') && st.other === 'channel') {
        const m = await center('#channel [id="c-5.0"] .body p');
        if (m) await page.mouse(m[0], m[1]);
        await sleep(150);
      }
      // The thread's link sits low in it: scrolled to its middle, for the
      // plain click and every way alike.
      // The page takes no click on what moved under the pointer in the
      // last 400 ms, so he waits as a reader would.
      if (dn.startsWith('a link')) {
        await js(`document.querySelector(${JSON.stringify(qs(st.other)[0])})?.scrollIntoView({ block: 'center' }), 0`);
        await sleep(500);
      }
      await watchLinks();
    };
    try {
      await prep();
      const n0 = s.posts.length;
      await linkClicks();
      const [, plain] = await pressKeyRelease(qs(st.other), async () => {});
      const plainPosts = posts(n0);
      const plainLink = await linkClicks();
      if (dn.startsWith('a link') && plainLink !== JSON.stringify([{ href: plainLink && JSON.parse(plainLink)[0]?.href, prevented: false }])) modBad.push([`${sn}, down on ${dn}, a plain click`, `the browser was not left to open the link: ${plainLink}`]);
      await tidy();
      const ways = {
        ...Object.fromEntries(Object.entries(mods).map(([m, k]) => [`${m} down and up in the press`, modKey(k)])),
        'Cmd then c': cmdC,
        ...Object.fromEntries(['Cmd', 'Shift', 'Ctrl', 'Alt'].flatMap((m) => [[`${m} held over the press (${m}+click)`, modWay(mods[m], true)], [`${m} down in the press and up after it`, modWay(mods[m], false)]])),
      };
      for (const [wn, way] of Object.entries(ways)) {
        await prep();
        const n = s.posts.length;
        let k, up;
        if (way.length) {
          let xy = null;
          for (const q of qs(st.other)) xy ||= await center(q);
          if (!xy) throw new Error('nothing at ' + qs(st.other).join(', '));
          k = { held: false };
          await way(xy);
          up = await now();
        } else [k, up] = await pressKeyRelease(qs(st.other), way);
        const link = await linkClicks();
        modCells++;
        const why = [];
        // On a Mac the browser takes a click with Ctrl down at its release
        // as the secondary click (the context menu's, as Slack's app does),
        // not as a click: it holds nothing and sends nothing, and is no
        // press to compare with a plain one.
        const secondary = macCtrl && /^Ctrl (held|down in the press and up after)/.test(wn);
        if (k.held || up.held) why.push(`it holds: ${k.banner || up.banner}`);
        else if (secondary) { if (posts(n).length) why.push(`a Ctrl+click asks ${JSON.stringify(posts(n))}`); }
        else if (wn !== 'Cmd then c' && (landed(up) !== landed(plain) || JSON.stringify(posts(n)) !== JSON.stringify(plainPosts))) why.push(`it lands ${landed(up)} and asks ${JSON.stringify(posts(n))}, where a plain click lands ${landed(plain)} and asks ${JSON.stringify(plainPosts)}`);
        if (dn.startsWith('a link') && wn !== 'Cmd then c' && !secondary && link !== plainLink) why.push(`the browser was left ${link} with the link, where a plain click left it ${plainLink}`);
        if (why.length) modBad.push([`${sn}, down on ${dn}, ${wn}`, ...why]);
        await tidy();
      }
      // x held since before the press: only the boxes take a typed key.
      if (dn === 'the other box') {
        await prep();
        const was = await now();
        await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...heldX, text: 'x', unmodifiedText: 'x' });
        const n = s.posts.length;
        const [k, up] = await pressKeyRelease(qs(st.other), async () => {
          for (let i = 0; i < 3; i++) {
            await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...heldX, text: 'x', unmodifiedText: 'x', autoRepeat: true });
            await sleep(40);
          }
        });
        await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...heldX });
        await sleep(150);
        modCells++;
        const why = [];
        const hisBox = sn === 'channel box' ? 'chanBox' : 'replyBox';
        const expect = { ...plain, [hisBox]: was[hisBox] + 'x' };
        if (k.held || up.held) why.push(`it holds: ${k.banner || up.banner}`);
        else if (landed(up) !== landed(expect) || JSON.stringify(posts(n)) !== JSON.stringify(plainPosts)) why.push(`it lands ${landed(up)} and asks ${JSON.stringify(posts(n))}, where a plain click after his x lands ${landed(expect)} and asks ${JSON.stringify(plainPosts)}`);
        if (why.length) modBad.push([`${sn}, x held since before the press, down on ${dn}`, ...why]);
        await tidy();
      }
    } catch (e) {
      modBad.push([`${sn}, down on ${dn}`, String(e).slice(0, 200)]);
    }
    await tidy();
  }
}
check(`a modifier alone is no act, whether it goes down and up in a press, is held over it (a Cmd+click, a Shift+click) or goes down in it and up after it: the press lands at its release as a plain click there does, and a link opens as the browser opens it; Cmd then c holds nothing; a key held since before the press repeats and ends nothing (${modCells} cells)`, !modBad.length && modCells === 142, modBad);
// No action on a message reaches slk naming no message: page.js's
// onAMessage (static.mjs checks it against slk's handlers) refused in
// slk.post, both posted directly and in every cell above.
const onAMessage = [...fs.readFileSync(path.join(assets, 'page.js'), 'utf8').match(/^const onAMessage = new Set\(\[(.*)\]\);$/m)[1].matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1]);
const before = s.posts.length;
const direct = await js(`Promise.all(${JSON.stringify(onAMessage)}.map((type) => slk.post({ type, id: 'empty-' + type, ...slk.target(null) }).then((r) => type + ' ' + r?.status + ' ' + r?.text)))`);
await sleep(300);
check(`slk.post refuses each of the ${onAMessage.length} actions on a message when it names no message, and slk hears none`, onAMessage.length > 10 && direct.every((r) => r.endsWith(' 0 That names no message the page shows, so nothing was sent.')) && !s.posts.slice(before).some((p) => onAMessage.includes(p.type)), direct);
// A name of only spaces, a tab, a newline or a zero-width space names no
// message either, nor does a message of another conversation's, nor a
// well-formed name the page does not show: slk.post sends a message
// action only for a message the page shows in the place it names
// (shownMessage), and does not lean on slk's handlers to refuse it.
const blanks = [' ', '   ', '\t', ' \n ', '\u200b', '\u00a0', '\ufeff', '\u200b1796292720.000100'];
const before2 = s.posts.length;
const blank = await js(`Promise.all(${JSON.stringify(onAMessage)}.flatMap((type) => ${JSON.stringify(blanks)}.map((message, i) => slk.post({ type, id: 'blank-' + type + '-' + i, ...slk.target(null), message }).then((r) => type + ' ' + JSON.stringify(message) + ' ' + r?.status + ' ' + r?.text))))`);
await sleep(300);
check(`slk.post refuses each of the ${onAMessage.length} actions on a message when its message is only spaces, a tab, a newline, a zero-width space, a no-break space or a byte-order mark (${blank.length} cells), and slk hears none`, blank.length === onAMessage.length * blanks.length && blank.every((r) => r.endsWith(' 0 That names no message the page shows, so nothing was sent.')) && !s.posts.slice(before2).some((p) => onAMessage.includes(p.type)), blank);
const held = await js(`(() => { const el = document.querySelector('#thread article.msg'); return { ...slk.target(slk.message(el)), id: el.id }; })()`);
const others = [
  ['a message of the thread named in another conversation', { ...held, channel: 'C2' }],
  ['a message of the thread named in another workspace', { ...held, team: 'T2' }],
  ['a well-formed name the page does not show', { ...held, message: '1796299999.000100' }],
  ['a message the channel shows named in the thread', { ...held, message: await js("document.querySelector('#channel article.msg').id.slice(2)") }],
];
const before3 = s.posts.length;
const notShown = await js(`Promise.all(${JSON.stringify(onAMessage)}.flatMap((type) => ${JSON.stringify(others)}.map(([what, t], i) => slk.post({ type, id: 'other-' + type + '-' + i, team: t.team, channel: t.channel, thread: t.thread, message: t.message }).then((r) => type + ', ' + what + ': ' + r?.status + ' ' + r?.text))))`);
await sleep(300);
check(`slk.post refuses each of the ${onAMessage.length} actions on a message when it names a message the page does not show in that place: one of another conversation's, another workspace's, a well-formed name it does not show (${notShown.length} cells), and slk hears none; the message it names is ${held.id}`, notShown.length === onAMessage.length * others.length && notShown.every((r) => r.endsWith(' 0 That names no message the page shows, so nothing was sent.')) && !s.posts.slice(before3).some((p) => onAMessage.includes(p.type)), notShown);
// A message slk removed after he selected it names nothing the page
// holds: each action naming it is refused, and slk hears none.
await sel(held.id);
const gone = await js(`slk.target(slk.message(document.getElementById(${JSON.stringify(held.id)})))`);
state.drop.add(held.id);
s.push('thread');
await caughtUp();
// slk moved the thread: his next act holds, he ends that hold, and
// posts in his act.
await page.asReader('0');
await page.endHold();
const before4 = s.posts.length;
const removed = [];
for (const type of onAMessage) {
  await page.asReader(`slk.post({ type: ${JSON.stringify(type)}, id: 'gone-${type}', ...${JSON.stringify(gone)} }).then((r) => { window.__gone = r; })`);
  await sleep(60);
  removed.push(`${type} ${await js('window.__gone?.status')} ${await js('window.__gone?.text')}`);
}
await sleep(300);
check(`slk.post refuses each of the ${onAMessage.length} actions on a message when it names a message slk removed after he selected it (${held.id}), and slk hears none`, !(await js(`!!document.getElementById(${JSON.stringify(held.id)})`)) && removed.length === onAMessage.length && removed.every((r) => r.endsWith(' 0 That names no message the page shows, so nothing was sent.')) && !s.posts.slice(before4).some((p) => onAMessage.includes(p.type)), removed);
state.drop.delete(held.id);
s.push('thread');
await caughtUp();
await page.asReader('0');
await page.endHold();
// The control: the message the page holds, named in its place, goes to
// slk once for each of the types, posted in his act.
const sent = [];
for (const type of onAMessage) {
  await page.asReader(`slk.post({ type: ${JSON.stringify(type)}, id: 'held-${type}', ...${JSON.stringify(gone)} })`);
  await sleep(60);
  sent.push([type, s.posts.filter((p) => p.id === `held-${type}`).length]);
}
check(`the message the page holds (${held.id}), named in its place, goes to slk once for each of the ${onAMessage.length} actions on a message`, sent.length === onAMessage.length && sent.every(([, n]) => n === 1), sent.filter(([, n]) => n !== 1));
const emptyAll = s.posts.filter((p) => onAMessage.includes(p.type) && !String(p.message ?? '').trim()).map((p) => `${p.type} ${p.id}`);
check('no action on a message reached slk naming no message, in any cell of this file', !emptyAll.length, emptyAll);
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
