// A key during a press that began with a layer open (page.js, the gate's
// overLayer): the press lands exactly as its release would, by the
// layer's outsidePress row when it is outside, by the layer when it is
// inside, and the key is dropped with the toast "Finish the click
// first.": never a question's answer, nothing in the ground, no hold.
// Esc is the one key that does not wait: it cuts the press (its release
// and its click land nothing, send nothing, select nothing) and closes
// the top layer at its keydown. One layer has a field Esc leaves before
// it closes the layer, All keys' search field (allkeys.js): a press on
// that field puts the cursor in it, so Esc with the button down cuts the
// press and leaves the field, the sheet stays, and Esc again closes it.
// Generated from the layers table: under every kind, a press on each
// target outside it (a channel message, a reaction, a link, a channel
// row in the list, the channel's box, the thread's commands control,
// Jump to…, the shade around a layer that has one) and on the
// layer itself, once with no key (what its
// release does) and once with a key while the button is down. The keys
// (y, n, Enter, Esc, Space and j, a letter the ground takes) take turns
// over the targets, so every kind meets each key and every target meets
// each key across the kinds. Invented content.
import { check, reset, caughtUp } from './holdwalk/table.mjs';
import { done, deadlineIn, sleep } from './lib.mjs';
import { layers, page, js, s, state, isOpen, sel, press, P } from './layers/setup.mjs';

deadlineIn(2_600_000);
state.refuse = () => false;
state.emoji = true;
const only = process.env.LAYER ? process.env.LAYER.split(',') : null;
const quiet = new Set(['older', 'seen', 'look', 'typing', 'read', 'draft', 'draft-preview', 'emoji-list', 'forward-list', 'message-more', 'jump-list', 'complete-list', 'people-list', 'profile', 'shortcut-list', 'marks-list', 'pins-list', 'presence-open', 'hidden-list']);
// Each question's yes, as the post it sends.
const yesOf = {
  delete: (p) => p.type === 'delete',
  'load-images': (p) => p.type === 'load-images',
  'remove-preview': (p) => p.type === 'remove-preview',
  hide: (p) => p.type === 'hide-author',
  join: (p) => p.type === 'open-mentioned-channel' && !!p.join,
  confirm: (p) => p.type === 'press' && p.message === '7.0',
  'forward-ask': (p) => p.type === 'forward',
  'view-question': (p) => p.type === 'drafts-delete',
  'apphome-confirm': (p) => p.type === 'apphome-press',
};
// What a layer's close tells slk, which Esc sends with a press down as
// with none: a form's close is slk's (forms.js cancel).
const closeOf = { form: ['form-close'] };
const allLayers = [...layers, {
  name: 'forward-ask',
  open: async () => {
    await sel(`m-${P}`);
    await press('F');
    for (let i = 0; i < 80 && !(await js("!!document.querySelector('.forward-shade .jump-row')")); i++) await sleep(25);
    await page.key('Enter');
    for (let i = 0; i < 40 && !(await isOpen('forward-ask')); i++) await sleep(25);
  },
}];
class NA extends Error {}
const center = (selector) => js(`(() => { for (const e of document.querySelectorAll(${JSON.stringify(selector)})) { const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue; const x = Math.round(r.left + Math.min(r.width / 2, 40)), y = Math.round(r.top + Math.min(r.height / 2, 8)); const at = document.elementFromPoint(x, y); if (at && (e.contains(at) || at.contains(e))) return [x, y]; } return null; })()`);
const at = (selector) => async () => { const xy = await center(selector); if (!xy) throw new NA(`nothing at ${selector}`); return xy; };
// inside is a point on the layer's own element: its first control, or
// the element itself.
const inside = async () => {
  const xy = await js(`(() => { const el = slk.top()?.el?.(); if (!el) return null; const c = [...el.querySelectorAll('button, [role=option], li, input, textarea')].find((x) => { const r = x.getBoundingClientRect(); return r.width && r.height; }) || el; const r = c.getBoundingClientRect(); if (!r.width) return null; const x = Math.round(r.left + Math.min(r.width / 2, 30)), y = Math.round(r.top + Math.min(r.height / 2, 8)); return el.contains(document.elementFromPoint(x, y)) ? [x, y] : null; })()`);
  if (!xy) throw new NA('no point on the layer');
  return xy;
};
const hitAt = (xy) => js(`(() => { const e = document.elementFromPoint(${xy[0]}, ${xy[1]}); const t = slk.top(); return !e ? 'nothing' : t?.el?.()?.contains(e) ? 'the layer' : e.closest('#keyline, #held') ? 'the key line' : 'outside'; })()`);
const targets = {
  'a channel message': at('#col-chan .stream-in article.msg .body p'),
  'a reaction': at('#col-chan .stream-in article.msg .reacts .react'),
  'a link': at('#col-chan .stream-in article.msg .body a[href]'),
  'a channel row in the list': at('#list .lrow:not([aria-current="true"]) .nm'),
  "the channel's box": at('#col-chan textarea'),
  "the thread's commands control": at('#head .cmd-more'),
  // The list's own, or the sidebar's where the t3 look hides the list's
  // (picker.css: the sidebar holds Jump, the list does not repeat it).
  'Jump to…': at('#list .jump-to, #pinned .pn-nav[data-nav="jump"]'),
  // A layer over a shade (Jump, Forward, the viewer, every key): the
  // shade beside its panel, which covers the rest.
  'the shade around it': async () => {
    const xy = await js("(() => { const el = slk.top()?.el?.(); for (const [x, y] of [[8, 450], [1430, 450], [720, 890], [720, 8]]) { const e = document.elementFromPoint(x, y); if (e && /shade/.test(String(e.className)) && !el?.contains(e)) return [x, y]; } return null; })()");
    if (!xy) throw new NA('no shade');
    return xy;
  },
  'the layer itself': inside,
};
const KEYS = {
  y: { key: 'y', code: 'KeyY', windowsVirtualKeyCode: 89, text: 'y' },
  n: { key: 'n', code: 'KeyN', windowsVirtualKeyCode: 78, text: 'n' },
  Enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' },
  Esc: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 },
  Space: { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' },
  j: { key: 'j', code: 'KeyJ', windowsVirtualKeyCode: 74, text: 'j' },
};
const keyNames = Object.keys(KEYS);
let lastXY = null;
async function mouse(type, xy) {
  if (type === 'mouseMoved' && lastXY && lastXY[0] === xy[0] && lastXY[1] === xy[1]) await page.cdp('Input.dispatchMouseEvent', { type, x: xy[0] + 1, y: xy[1] });
  await page.cdp('Input.dispatchMouseEvent', type === 'mouseMoved' ? { type, x: xy[0], y: xy[1] } : { type, x: xy[0], y: xy[1], button: 'left', clickCount: 1 });
  lastXY = xy;
}
// pressWith presses the left button at xy and releases it 240 ms later,
// with key k pressed and let go while the button is down (none: no key).
const pressWith = async (xy, k) => {
  await mouse('mouseMoved', xy);
  await mouse('mousePressed', xy);
  await sleep(80);
  if (k) {
    const d = KEYS[k];
    await page.cdp('Input.dispatchKeyEvent', { type: d.text ? 'keyDown' : 'rawKeyDown', ...d, ...(d.text ? { unmodifiedText: d.text } : {}) });
    await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: d.key, code: d.code, windowsVirtualKeyCode: d.windowsVirtualKeyCode });
  }
  await sleep(160);
  await mouse('mouseReleased', xy);
};
const here = () => js(`(() => { const a = document.activeElement; return JSON.stringify({ open: slk.layers.filter((l) => l.open()).map((l) => l.name), held: slk.holding(), on: !a || a === document.body ? 'body' : a.tagName + (a.id ? '#' + a.id : '') + '.' + String(a.className).split(' ')[0], selected: [...document.querySelectorAll('.msg.sel')].map((m) => m.id).join(','), conv: document.querySelector('#channel .msgs')?.dataset.thread || '', field: a?.value ?? null }); })()`).then(JSON.parse);
const closeOtherTabs = async () => {
  const href = await js('location.href');
  let closed = 0;
  for (const t of await page.tabs()) {
    if (t.url === href) continue;
    const port = new URL(t.webSocketDebuggerUrl || 'ws://127.0.0.1:0/').port;
    if (!port || port === '0') continue;
    await fetch(`http://127.0.0.1:${port}/json/close/${t.id}`).catch(() => {});
    closed++;
  }
  await page.cdp('Page.bringToFront', {}).catch(() => {});
  return closed;
};
// A cell that sent anything is followed by slk settling it and a reload:
// a yes leaves its message pending, and a message pending takes no
// second yes.
let dirty = false;
const watchToasts = () => js('(window.__toasts = [], window.__toastOwn || (window.__toastOwn = slk.toast, slk.toast = (...a) => (window.__toasts.push(String(a[0])), window.__toastOwn(...a))), 0)');
// settled waits for the images to load: one that arrives moves what is
// under his pointer.
const settled = async () => {
  for (let i = 0; i < 40 && !(await js('[...document.images].every((i) => i.complete)')); i++) await sleep(50);
};
async function fresh() {
  await page.size(1440, 900);
  await closeOtherTabs();
  if (dirty) {
    dirty = false;
    state.outcomes = state.outcomes.map(([id, st, why]) => [id, st === 'pending' ? 'done' : st, why]);
    s.push('outcomes');
    await caughtUp();
    await page.reload();
    await page.seen();
  }
  try {
    await reset({ thread: true, w: 1440 });
  } catch {
    await page.reload();
    await page.seen();
    await reset({ thread: true, w: 1440 });
  }
  await page.endHold();
  await settled();
}
// stillAt is the point of a target once it held still: he looks before
// he clicks, and a control that just moved takes no press (page.js,
// stillUnder), as the layer's own redraws can move it.
const stillAt = async (target) => {
  let xy = await target();
  for (let i = 0; i < 20; i++) {
    await page.untilClickActs(xy);
    await sleep(300);
    const now = await target();
    if (now[0] === xy[0] && now[1] === xy[1] && !(await js(`slk.clickWaits(${xy[0]}, ${xy[1]})`))) return xy;
    xy = now;
  }
  return xy;
};
const post = (p) => `${p.type}${p.message ? ' m:' + p.message : ''}${p.join ? ' join' : ''}${p.channel ? ' ' + p.channel : ''}`;
// cell opens layer l, presses target tn (with key k, or none), and says
// what it did.
const cell = async (l, tn, k) => {
  await fresh();
  await l.open();
  await caughtUp();
  await sleep(120);
  for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
  if (!(await isOpen(l.name))) throw new NA('did not open');
  // His pointer comes to the target first: what it shows on hover is
  // drawn before he presses.
  await mouse('mouseMoved', await targets[tn]());
  const xy = await stillAt(targets[tn]);
  const hit = await hitAt(xy);
  if (tn === 'the layer itself' ? hit !== 'the layer' : hit !== 'outside') throw new NA(`${tn} is under ${hit}`);
  await watchToasts();
  const tabs0 = (await page.tabs()).length;
  const n0 = s.posts.length;
  const before = await here();
  // Whether the press is on All keys' search field, where the sheet has
  // one.
  const onSearch = l.name === 'all-keys' && (await js(`document.elementFromPoint(${xy[0]}, ${xy[1]})?.tagName === 'INPUT'`));
  await pressWith(xy, k);
  await sleep(250);
  await caughtUp();
  const after = await here();
  const sentNow = s.posts.slice(n0).filter((p) => !quiet.has(p.type));
  const out = { before, after, onSearch, sent: sentNow.map(post), tabs: (await page.tabs()).length - tabs0, yes: !!yesOf[l.name] && sentNow.some(yesOf[l.name]), toasts: await js('window.__toasts.slice()') };
  if (out.sent.length || out.tabs) dirty = true;
  // Esc left the search field and the sheet stayed: his second Esc.
  if (onSearch && k === 'Esc') {
    await page.key('Escape');
    await sleep(250);
    out.second = await here();
  }
  await page.endHold();
  return out;
};

const bad = [];
const searchCells = []; // Esc with the button down on All keys' search field
const rows = [];
const met = {}; // kind -> keys it met; target -> keys it met
let n = 0;
for (const [li, l] of allLayers.entries()) {
  if (only && !only.includes(l.name)) continue;
  for (const [ti, tn] of Object.keys(targets).entries()) {
    // All keys pressed on itself always meets Esc: where the sheet has a
    // search field the press is on it, and Esc there has the one rule of
    // its kind.
    const k = l.name === 'all-keys' && tn === 'the layer itself' ? 'Esc' : keyNames[(li + ti) % keyNames.length];
    const r = { layer: l.name, target: tn, key: k };
    try {
      const release = await cell(l, tn, null);
      const during = await cell(l, tn, k);
      r.release = release.sent;
      r.during = during.sent;
      const same = JSON.stringify(release.sent) === JSON.stringify(during.sent) && release.tabs === during.tabs && JSON.stringify(release.after.open) === JSON.stringify(during.after.open) && release.after.conv === during.after.conv;
      const toast = during.toasts.includes('Finish the click first.');
      const cut = JSON.stringify(during.sent) === JSON.stringify(closeOf[l.name] || []) && !during.tabs && !during.yes && !during.after.held && !during.toasts.length && during.after.conv === during.before.conv && during.after.selected === during.before.selected;
      const closed = (now) => JSON.stringify(now.open) === JSON.stringify(during.before.open.filter((x) => x !== l.name));
      const told = { ...r, same, yes: during.yes, toast, held: during.after.held, release: { ...release.after, sent: release.sent, tabs: release.tabs }, during: { ...during.after, sent: during.sent, tabs: during.tabs, toasts: during.toasts } };
      if (k === 'Esc' && during.onSearch) {
        // On the search field Esc leaves the field (the cursor is in no
        // field after it) and the sheet stays; the second Esc closes it.
        const left = JSON.stringify(during.after.open) === JSON.stringify(during.before.open) && during.after.field === null;
        searchCells.push({ ...told, ok: cut && left && closed(during.second), second: during.second });
      } else {
        // A yes comes only from his press on the question's own yes, as
        // its release gives it; a hold only where the release holds.
        const ok = k === 'Esc'
          ? cut && closed(during.after)
          : same && during.yes === release.yes && toast && during.after.held === release.after.held && (release.after.field === null || during.after.field === release.after.field);
        if (!ok) bad.push(told);
      }
      (met[l.name] ||= new Set()).add(k);
      (met[tn] ||= new Set()).add(k);
      n++;
    } catch (e) {
      if (e instanceof NA) r.na = e.message;
      else {
        r.error = String(e).slice(0, 200);
        bad.push(r);
      }
    }
    rows.push(r);
    console.log('INFO', JSON.stringify(r));
  }
}
check(`a key during a press that began with a layer open is dropped with "Finish the click first.", and the press lands as its release does: the same posts, tabs, layers, conversation, yes and hold as the same press with no key, nothing typed; Esc cuts the press and closes the layer: nothing sent but the layer's close (a form's), nothing opened, selected or held, and no toast (${n} cells over ${new Set(rows.filter((r) => !r.na && !r.error).map((r) => r.layer)).size} kinds)`, !bad.length && (only || n >= 120), bad.slice(0, 12));
check(`Esc while the button is down on All keys' search field cuts the press and leaves the field, and the sheet stays open: nothing is sent or held and no toast shows; a second Esc closes the sheet (${searchCells.length} cells: none where All keys has no search field, and Esc closes it as it closes every layer)`, searchCells.every((c) => c.ok), searchCells.filter((c) => !c.ok));
// The shade is under a few kinds only: the keys it met are listed.
check('every target but the shade met every key across the kinds', only || Object.keys(targets).filter((t) => t !== 'the shade around it').every((t) => met[t]?.size === keyNames.length), Object.fromEntries(Object.keys(targets).map((t) => [t, [...(met[t] || [])]])));
for (const r of rows.filter((x) => x.na)) console.log(`NA ${r.layer} | ${r.target} | ${r.na}`);
check('(listed for reading) cells not run, and why', true, rows.filter((r) => r.na).map((r) => `${r.layer} | ${r.target} | ${r.na}`));
done();
