// One press at a time (page.js, pressDown): a second pointer pressed
// while a press is on ends that press, which lands nothing more, and is
// swallowed with every event of its own, saying "Finish the click
// first."; a press whose pointerup was lost ends at the next press of
// its pointer or at the window's blur; a drag that ends on another
// control acts on nothing and says nothing. Each way runs under a layer
// whose outside press closes it (more), one whose outside press closes
// it and acts (delete), the command line, and no layer: two touch points
// at once; a mouse held on a channel message while a touch taps (the
// layer, or a thread message); a mouse pressed and never released, his
// key, a new press on the key line, a window blur; a press on a control
// of the layer (or of the key line) released on a channel message; a
// drag from one control of the layer (or of the key line) to the next. Every cell: no
// hold (nothing moved without him), nothing posted, a layer still open
// has the cursor, nothing of a swallowed pointer or of an ended press's
// release reaches a listener of the page's, and his next key acts.
// Invented content.
import { check, done, deadlineIn, sleep, windowAway } from './lib.mjs';
import { reset, caughtUp } from './holdwalk/table.mjs';
import { layers, page, js, s, state, isOpen } from './layers/setup.mjs';

deadlineIn(1_200_000);
state.refuse = () => false;
const W = 1440, H = 900;
const finish = 'Finish the click first.';
const moved = 'The page moved. Click again.';
// Posts that only read (the page asks slk for them as it draws).
const quiet = new Set(['older', 'seen', 'look', 'typing', 'read', 'draft', 'draft-preview', 'emoji-list', 'forward-list', 'message-more', 'jump-list', 'complete-list', 'people-list', 'profile', 'shortcut-list']);

// Every press event as the page's own listeners would hear it: on the
// document, after the gate (a stopped event never comes here), and at
// the window before it (which pointer is which).
await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
  window.__in = []; window.__heard = [];
  for (const ty of ['pointerdown', 'pointerup', 'pointercancel', 'mousedown', 'mouseup', 'click', 'auxclick', 'contextmenu']) {
    addEventListener(ty, (e) => window.__in.push([ty, e.pointerType || '', e.pointerId ?? null]), true);
    document.addEventListener(ty, (e) => window.__heard.push([ty, e.pointerType || '', e.pointerId ?? null]));
  }
})()` });
await page.cdp('Page.reload', {});
await sleep(1500);

const here = () => js(`(() => { const a = document.activeElement; const t = slk.top(); const b = document.getElementById('held'); return JSON.stringify({ open: slk.layers.filter((l) => l.open()).map((l) => l.name), top: t?.name || '', drawn: !!t?.el?.(), inTop: !!t?.el?.()?.contains(a), on: !a || a === document.body ? 'body' : a.tagName + (a.id ? '#' + a.id : ''), held: slk.holding(), banner: b && !b.hidden ? b.dataset.text.replace(/\\n/g, ' / ').slice(0, 140) : '', selected: [...document.querySelectorAll('.msg.sel')].map((m) => m.id).join(',') }); })()`).then(JSON.parse);
const center = (q) => js(`(() => { for (const e of document.querySelectorAll(${JSON.stringify(q)})) { const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue; const x = Math.round(r.left + Math.min(r.width / 2, 40)), y = Math.round(r.top + Math.min(r.height / 2, 8)); const at = document.elementFromPoint(x, y); if (at && (e.contains(at) || at.contains(e))) return [x, y]; } return null; })()`);
// The middle of each control a point of which hits it: the top layer's,
// else the key line's hints.
const controls = () => js(`(() => { const el = slk.top()?.el?.() || document.getElementById('keyline'); const out = []; for (const e of el.querySelectorAll('button, [role=menuitem], [role=option], input, textarea, select, .hint')) { const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue; const x = Math.round(r.left + Math.min(r.width / 2, 30)), y = Math.round(r.top + r.height / 2); const at = document.elementFromPoint(x, y); if (at && (e === at || e.contains(at)) && !out.some((o) => o[2] === e)) out.push([x, y, e]); } return out.map(([x, y]) => [x, y]); })()`);
const keylineGap = () => js(`(() => { const k = document.getElementById('keyline'); const r = k.getBoundingClientRect(); for (let x = Math.round(r.right) - 4; x > r.left; x -= 6) { const e = document.elementFromPoint(x, Math.round(r.top + r.height / 2)); if (e && k.contains(e) && !e.closest('button, a, input, kbd, [role=button], .hint')) return [x, Math.round(r.top + r.height / 2)]; } return null; })()`);
const closeOtherTabs = async () => {
  const href = await js('location.href');
  for (const t of await page.tabs()) {
    if (t.url === href) continue;
    const port = new URL(t.webSocketDebuggerUrl || 'ws://127.0.0.1:0/').port;
    if (port && port !== '0') await fetch(`http://127.0.0.1:${port}/json/close/${t.id}`).catch(() => {});
  }
  await page.cdp('Page.bringToFront', {}).catch(() => {});
};

const M = (type, xy, o = {}) => page.cdp('Input.dispatchMouseEvent', { type, x: xy[0], y: xy[1], button: type === 'mouseMoved' ? (o.buttons ? 'left' : 'none') : 'left', buttons: o.buttons ?? (type === 'mousePressed' ? 1 : 0), clickCount: type === 'mouseMoved' ? 0 : 1 });
const touch = (type, pts) => page.cdp('Input.dispatchTouchEvent', { type, touchPoints: pts });
// A reader who looks before he presses: each point's control has held
// still long enough for a press on it to act (slk.clickWaits).
const still = async (...pts) => {
  for (const xy of pts) {
    await page.untilClickActs(xy);
  }
};
const quick = async (xy) => { await M('mouseMoved', xy); await M('mousePressed', xy); await M('mouseReleased', xy, { buttons: 0 }); };
const keyJ = async () => {
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'j', code: 'KeyJ', windowsVirtualKeyCode: 74, text: 'j', unmodifiedText: 'j' });
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'j', code: 'KeyJ', windowsVirtualKeyCode: 74 });
  await sleep(150);
};
// The pointerIds the window saw go down, in order.
const downs = (inn) => inn.filter(([t]) => t === 'pointerdown').map(([, , id]) => id);
const heardOf = (heard, id) => heard.filter(([, , pid]) => pid === id).map(([t, pt]) => `${t}:${pt}`);

// Each way presses and says what of it must reach no listener: the
// pointerIds swallowed, and whether the first press's release (its
// pointerup and click) must be silent too.
const ways = {
  'two touch points at once': async (c) => {
    // The second finger is refused while the first one's press stands
    // ("Finish the click first."): the lib's press wrapper is told.
    page.refusedPress('a second pointer while a press stands: "Finish the click first."');
    await touch('touchStart', [{ x: c.out[0], y: c.out[1], id: 1 }, { x: c.out2[0], y: c.out2[1], id: 2 }]);
    await sleep(80);
    await touch('touchEnd', []);
    return { second: 1, toast: finish };
  },
  'a mouse held on a channel message while a touch taps': async (c) => {
    await M('mouseMoved', c.out);
    await M('mousePressed', c.out);
    await sleep(60);
    page.refusedPress('a second pointer while a press stands: "Finish the click first."');
    await touch('touchStart', [{ x: c.tap[0], y: c.tap[1], id: 3 }]);
    await sleep(60);
    await touch('touchEnd', []);
    await sleep(60);
    await M('mouseReleased', c.out, { buttons: 0 });
    return { second: 1, firstRelease: true, toast: finish };
  },
  'a mouse never released, his key, a press on the key line, a window blur': async (c) => {
    await M('mouseMoved', c.out);
    await M('mousePressed', c.out);
    await sleep(300);
    await keyJ();
    await quick(c.gap);
    await sleep(200);
    await M('mouseMoved', c.out);
    await M('mousePressed', c.out);
    await sleep(200);
    await windowAway(page, js);
    await M('mouseReleased', c.out, { buttons: 0 });
    return { firstRelease: true, blurred: true };
  },
  // The checker saw "The page moved. Click again." here: a press on a row
  // of the More menu, released on a channel message.
  'a press on a control of the layer, released on a channel message': async (c) => {
    const a = c.controls[0];
    await M('mouseMoved', a);
    await M('mousePressed', a);
    for (let i = 1; i <= 5; i++) { await M('mouseMoved', [Math.round(a[0] + ((c.out[0] - a[0]) * i) / 5), Math.round(a[1] + ((c.out[1] - a[1]) * i) / 5)], { buttons: 1 }); await sleep(30); }
    await M('mouseReleased', c.out, { buttons: 0 });
    return { drag: true };
  },
  'a drag from one control to the next': async (c) => {
    if (c.controls.length < 2) return { na: `${c.controls.length} control` };
    const [a, b] = c.controls;
    await M('mouseMoved', a);
    await M('mousePressed', a);
    for (let i = 1; i <= 5; i++) { await M('mouseMoved', [Math.round(a[0] + ((b[0] - a[0]) * i) / 5), Math.round(a[1] + ((b[1] - a[1]) * i) / 5)], { buttons: 1 }); await sleep(30); }
    await M('mouseReleased', b, { buttons: 0 });
    return { drag: true };
  },
};
const under = [...layers.filter((l) => ['more', 'delete', 'command-line'].includes(l.name)), { name: 'no layer', open: async () => {} }];

let dirty = false;
async function fresh() {
  await page.size(W, H);
  await closeOtherTabs();
  if (dirty) {
    dirty = false;
    await page.cdp('Page.reload', {});
    await sleep(1500);
  }
  await reset({ thread: true, w: W });
  await page.endHold();
  await js('(getSelection().removeAllRanges(), 0)');
  await js('(window.__toasts = [], window.__toastOwn || (window.__toastOwn = slk.toast, slk.toast = (...a) => (window.__toasts.push(String(a[0])), window.__toastOwn(...a))), 0)');
}
const bad = { held: [], posted: [], stranded: [], heard: [], toast: [], next: [], open: [], errors: [] };
const rows = [];
for (const l of under) {
  for (const [wn, way] of Object.entries(ways)) {
    const r = { layer: l.name, way: wn };
    try {
      await fresh();
      await l.open();
      await caughtUp();
      await sleep(150);
      for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
      if (l.name !== 'no layer' && !(await isOpen(l.name))) throw new Error('did not open');
      await js('slk.seenPaint() || 0');
      const c = { out: await center('#col-chan .stream-in article.msg .body p'), out2: await center('#col-main .stream-in article.msg .body p'), gap: await keylineGap(), controls: await controls() };
      c.tap = l.name === 'no layer' ? c.out2 : c.controls[0];
      if (!c.out || !c.out2 || !c.gap || !c.tap) throw new Error(`no point: ${JSON.stringify(c)}`);
      const before = await here();
      await js('(window.__in = [], window.__heard = [], window.__toasts = [], 0)');
      const n0 = s.posts.length;
      await still(c.out, c.out2, c.gap, c.tap, ...c.controls.slice(0, 2));
      const w = await way(c);
      if (w.na) { r.na = w.na; rows.push(r); console.log('INFO', JSON.stringify(r)); continue; }
      await sleep(300);
      await caughtUp();
      const after = await here();
      const inn = await js('window.__in');
      const heard = await js('window.__heard');
      r.after = after;
      r.toasts = await js('window.__toasts');
      r.sent = s.posts.slice(n0).filter((p) => !quiet.has(p.type)).map((p) => p.type);
      r.heard = heard.map(([t, pt, id]) => `${t}:${pt}:${id}`);
      if (s.posts.length > n0 || w.blurred) dirty = true;
      if (after.held) bad.held.push([l.name, wn, after.banner]);
      if (r.sent.length) bad.posted.push([l.name, wn, r.sent]);
      if (after.top && after.drawn && !after.inTop) bad.stranded.push([l.name, wn, after.open, after.on]);
      const ids = downs(inn);
      if (w.second) {
        const swallowed = heardOf(heard, ids[w.second]);
        if (swallowed.length) bad.heard.push([l.name, wn, `the second pointer (${ids[w.second]}) reached the page`, swallowed]);
      }
      if (w.firstRelease) {
        // After the press ended (the touch, the key line's press, the
        // blur), the first press's own release and click land nothing.
        const late = heard.filter(([t, , id]) => id === ids[0] && ['pointerup', 'click'].includes(t)).length;
        const lastDown = heard.map(([t]) => t).lastIndexOf('pointerdown');
        if (wn.startsWith('a mouse held') && late) bad.heard.push([l.name, wn, 'the held mouse\'s release reached the page', r.heard]);
        if (w.blurred && heard.slice(lastDown + 1).some(([t]) => t === 'click')) bad.heard.push([l.name, wn, 'a click after the blur', r.heard]);
      }
      if (w.toast && !r.toasts.includes(w.toast)) bad.toast.push([l.name, wn, `no "${w.toast}"`, r.toasts]);
      if (!w.toast && r.toasts.some((t) => t === moved || (t === finish && !wn.includes('never released')))) bad.toast.push([l.name, wn, r.toasts]);
      if (w.drag && l.name !== 'no layer' && !after.open.includes(l.name)) bad.open.push([l.name, wn, after.open]);
      if (w.drag && after.selected !== before.selected) bad.open.push([l.name, wn, `selected ${before.selected} -> ${after.selected}`]);
      // His next key, once the press has ended: it acts (no toast saying
      // the click is still on).
      for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
      await js('(window.__toasts = [], 0)');
      await keyJ();
      const k = await js('window.__toasts');
      if (k.includes(finish) || (await js('slk.holding()'))) bad.next.push([l.name, wn, k, (await here()).banner]);
    } catch (e) {
      r.error = String(e).slice(0, 200);
      bad.errors.push([l.name, wn, r.error]);
      dirty = true;
    }
    rows.push(r);
    console.log('INFO', JSON.stringify(r));
    await page.endHold();
  }
}
const ran = rows.filter((r) => !r.na && !r.error).length;
check('no press of another pointer, a lost release or a drag holds', !bad.held.length, bad.held);
check('nothing is posted', !bad.posted.length, bad.posted);
check('a layer open and drawn has the cursor after every press', !bad.stranded.length, bad.stranded);
check('a second pointer, and the release of a press that ended, reach no listener of the page\'s', !bad.heard.length, bad.heard);
check('a second pointer says "Finish the click first."; a drag and a lost release say nothing ("The page moved" never)', !bad.toast.length, bad.toast);
check('a drag from a layer\'s control leaves the layer open, and selects nothing', !bad.open.length, bad.open);
check('his next key acts', !bad.next.length, bad.next);
check(`no cell errors (${ran} of ${rows.length} ran)`, !bad.errors.length && ran >= 18, bad.errors);
check('(listed for reading) cells not run, and why', true, rows.filter((r) => r.na).map((r) => [r.layer, r.way, r.na]));
done();
