// press-escape: Escape while his button is down cuts the press (page.js,
// the gate): its release and its click land nothing and send nothing, and
// Escape is his next act, doing what Escape does with no press (it closes
// the top layer at its keydown, as Slack's dialog does, or does what it
// does in the ground). Pressed with the mouse and with a finger, on a
// message's text, a link, a reaction and a Block Kit button outside each
// layer kind (and with none), and on the top layer's own first button (a
// question's Delete or OK, a menu's row): after the release the page is
// where Escape alone leaves it, what was sent is what Escape alone sends,
// nothing holds, no toast says "Finish the click first.", and his next key
// acts. Invented content.
import { check, done, deadlineIn, sleep } from './lib.mjs';
import { reset, caughtUp } from './holdwalk/table.mjs';
import { layers, page, js, s, state, isOpen } from './layers/setup.mjs';

deadlineIn(+(process.env.PE_DEADLINE || 6_000_000));
state.refuse = () => false;
class NA extends Error {}
const quiet = new Set(['older', 'seen', 'look', 'typing', 'read', 'draft', 'draft-preview', 'emoji-list', 'forward-list', 'message-more', 'jump-list', 'complete-list', 'people-list', 'profile', 'shortcut-list']);
const onlyLayers = process.env.PE_LAYERS ? process.env.PE_LAYERS.split(',') : null;
const finish = 'Finish the click first.';

const center = (selector) => js(`(() => { for (const e of document.querySelectorAll(${JSON.stringify(selector)})) { const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue; const x = Math.round(r.left + Math.min(r.width / 2, 40)), y = Math.round(r.top + Math.min(r.height / 2, 8)); const c = e.closest('.stream')?.getBoundingClientRect(); if (c && (y < c.top + 4 || y > c.bottom - 4)) continue; const h = document.elementFromPoint(x, y); if (h && (e === h || e.contains(h))) return [x, y]; } return null; })()`);
// The top layer's first button that acts (a question's first answer, a
// menu's first row), at its middle.
const layerButton = () => js(`(() => { const el = slk.top()?.el?.(); if (!el) return null; for (const b of el.querySelectorAll('button')) { if (slk.acting(b) !== b || b.disabled) continue; const r = b.getBoundingClientRect(); if (!r.width || !r.height) continue; const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2); const h = document.elementFromPoint(x, y); if (h && (b === h || b.contains(h))) return [x, y, (b.textContent || '').trim().slice(0, 30)]; } return null; })()`);
const targets = {
  "a message's text": () => center('#col-chan .stream-in article.msg ~ article.msg .body p'),
  'a link in a message': () => center('#col-chan .stream-in article.msg .body a[href]'),
  'a reaction in a message': () => center('#col-chan .stream-in article.msg .reacts .react'),
  "a message's Block Kit button": () => center('#col-chan .stream-in article.msg button.btn'),
  "the top layer's first button": layerButton,
};
const inLayer = (xy) => js(`(() => { const e = document.elementFromPoint(${xy[0]}, ${xy[1]}); const t = slk.top(); return !!e && !!t?.el?.()?.contains(e); })()`);
const clearOfLayer = (xy) => js(`(() => { const [x, y] = ${JSON.stringify(xy)}; const r = slk.top()?.el?.()?.getBoundingClientRect(); if (!r?.width) return [x, y]; let [nx, ny] = [x, y]; if (x < r.left && x > r.left - 12) nx = r.left - 12; if (x > r.right && x < r.right + 12) nx = r.right + 12; if (y < r.top && y > r.top - 12) ny = r.top - 12; if (y > r.bottom && y < r.bottom + 12) ny = r.bottom + 12; return [Math.round(nx), Math.round(ny)]; })()`);
const here = () => js(`(() => { const a = document.activeElement; const t = slk.top(); const b = document.getElementById('held'); return { open: slk.layers.filter((l) => l.open()).map((l) => l.name), top: t?.name || '', on: !a || a === document.body ? 'the body' : a.tagName + (a.id ? '#' + a.id : ''), held: slk.holding(), banner: b && !b.hidden ? b.textContent.replace(/\\s+/g, ' ').trim().slice(0, 200) : '', pressOn: slk.pressOn(), sel: [...document.querySelectorAll('article.msg.sel')].map((m) => m.id).join(), tabs: 0 }; })()`);
const spy = () => js('(window.__toasts = [], window.__toastOwn || (window.__toastOwn = slk.toast, slk.toast = (...a) => (window.__toasts.push(String(a[0])), window.__toastOwn(...a))), 0)');
const toasts = () => js('window.__toasts.slice()');
const mouse = (type, xy, buttons) => page.cdp('Input.dispatchMouseEvent', { type, x: xy[0], y: xy[1], button: type === 'mouseMoved' ? (buttons ? 'left' : 'none') : 'left', buttons, clickCount: type === 'mouseMoved' ? 0 : 1 });
const touch = (type, pts) => page.cdp('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i + 1 })) });
const key = async (k, code, vk) => {
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, ...(k.length === 1 ? { text: k, unmodifiedText: k } : {}) });
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk });
};
const esc = () => key('Escape', 'Escape', 27);
const keyJ = () => key('j', 'KeyJ', 74);

const settings = [{ name: 'no layer', open: async () => {} }, ...layers].filter((l) => !onlyLayers || onlyLayers.includes(l.name));
const rows = [];
const alone = {};
// Each cell starts on a reloaded page, and its start is asserted: the
// first cell of a layer kind (Escape alone) declares it (the layers open,
// the top one, where the cursor is, the selection, the channel stream's
// scroll), and a cell that starts elsewhere fails as "wrong start".
const declared = {};
const startOf = async () => { const h = await here(); return JSON.stringify([h.open, h.top, h.on, h.sel, h.held, await js("Math.round(document.querySelector('#chan-stream')?.scrollTop ?? -1)")]); };
async function fresh(l) {
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: false }).catch(() => {});
  await page.size(1440, 900);
  await page.cdp('Page.reload', {});
  await sleep(1200);
  state.drop = new Set();
  await reset({ thread: true, w: 1440 });
  for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
  await l.open();
  await caughtUp();
  await sleep(150);
  for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
  // The start as declared: the layer named open, nothing held.
  if (l.name !== 'no layer' && !(await isOpen(l.name))) throw new Error(`wrong start: ${l.name} did not open`);
  if (await js('slk.holding()')) throw new Error('wrong start: a hold stands');
  await js('slk.seenPaint?.() || 0');
  const st = await startOf();
  declared[l.name] ??= st;
  if (st !== declared[l.name]) throw new Error(`wrong start: ${st}, declared ${declared[l.name]}`);
}
// What he does next, and what it does: Esc in a layer, else j.
async function next(r) {
  await spy();
  await page.seen(); // slk's answer to his press (a form's close) shown: the raw key below acts
  if (r.after.top) await esc();
  else await keyJ();
  await sleep(250);
  await caughtUp();
  r.next = await here();
  r.nextToasts = await toasts();
}
for (const l of settings) {
  // Escape alone, with no press: where it leaves the page, what it sends.
  const a = { layer: l.name, target: 'none', way: 'Escape alone' };
  try {
    await fresh(l);
    await spy();
    const n0 = s.posts.length;
    a.before = await here();
    await esc();
    await sleep(350);
    await caughtUp();
    a.after = await here();
    a.toasts = await toasts();
    a.sent = s.posts.slice(n0).filter((p) => !quiet.has(p.type)).map((p) => p.type);
  } catch (e) {
    a.error = String(e.stack || e).slice(0, 300);
  }
  alone[l.name] = a;
  rows.push(a);
  console.log('INFO', JSON.stringify(a).slice(0, 1500));
  for (const [tn, target] of Object.entries(targets)) {
    for (const way of ['mouse', 'finger']) {
      const r = { layer: l.name, target: tn, way };
      try {
        if (tn === "the top layer's first button" && l.name === 'no layer') throw new NA('no layer is open');
        await fresh(l);
        let xy = await target();
        if (!xy) throw new NA(`no ${tn} on screen`);
        r.label = xy[2] || '';
        xy = xy.slice(0, 2);
        const inside = tn === "the top layer's first button";
        if (!inside && (await inLayer(xy))) throw new NA(`the layer covers ${tn}`);
        if (way === 'finger') {
          if (!inside) xy = await clearOfLayer(xy);
          await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
        }
        await spy();
        const n0 = s.posts.length;
        const tabs0 = (await page.tabs()).length;
        r.before = await here();
        if (way === 'finger') await touch('touchStart', [xy]);
        else {
          await mouse('mouseMoved', xy, 0);
          await sleep(450);
          await mouse('mousePressed', xy, 1);
        }
        await sleep(150);
        r.pressOnBefore = await js('slk.pressOn()');
        await esc();
        await sleep(150);
        r.during = await here();
        if (way === 'finger') await touch('touchEnd', []);
        else await mouse('mouseReleased', xy, 0);
        await sleep(350);
        await caughtUp();
        r.after = await here();
        r.toasts = await toasts();
        r.sent = s.posts.slice(n0).filter((p) => !quiet.has(p.type)).map((p) => p.type);
        r.tabs = (await page.tabs()).length - tabs0;
        await next(r);
      } catch (e) {
        if (e instanceof NA) r.na = e.message;
        else r.error = String(e.stack || e).slice(0, 300);
      }
      rows.push(r);
      console.log('INFO', JSON.stringify(r).slice(0, 1500));
      await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 2, y: 2, button: 'left', buttons: 0, clickCount: 1 }).catch(() => {});
      for (let i = 0; i < 3 && (await js('slk.holding()').catch(() => false)); i++) await page.endHold();
    }
  }
}
const ran = rows.filter((r) => r.way !== 'Escape alone' && !r.na && !r.error);
const say = (r) => [r.layer, r.target, r.way, r.label, { before: r.before, during: r.during, after: r.after, sent: r.sent, tabs: r.tabs, toasts: r.toasts, next: r.next, alone: alone[r.layer]?.after, aloneSent: alone[r.layer]?.sent }];
check(`(listed for reading) Escape alone under each layer kind: where it leaves the page, what it sends (${settings.length} kinds)`, true, settings.map((l) => [l.name, alone[l.name]?.after?.open, alone[l.name]?.sent, alone[l.name]?.error]));
check(`every cell pressed: his press was on when Escape came (${ran.length} cells)`, ran.every((r) => r.pressOnBefore), ran.filter((r) => !r.pressOnBefore).map(say));
check('Escape during a press cuts it: the press is over after its release', ran.every((r) => !r.after.pressOn), ran.filter((r) => r.after.pressOn).map(say));
const sameAsAlone = (r) => { const a = alone[r.layer]; return !!a?.after && JSON.stringify(r.after.open) === JSON.stringify(a.after.open) && JSON.stringify(r.sent) === JSON.stringify(a.sent) && !r.tabs; };
check('after the release the layers are where Escape alone leaves them (it closed the top one at its keydown), and what was sent is what Escape alone sends: the release and the click sent nothing and opened no tab', ran.every(sameAsAlone), ran.filter((r) => !sameAsAlone(r)).map(say));
check('the top layer closed at the keydown: while his button was still down, the layers were already where Escape alone leaves them', ran.every((r) => JSON.stringify(r.during.open) === JSON.stringify(alone[r.layer]?.after?.open)), ran.filter((r) => JSON.stringify(r.during.open) !== JSON.stringify(alone[r.layer]?.after?.open)).map(say));
check('no toast says "Finish the click first." and nothing holds, after the release or at his next key', ran.every((r) => !r.toasts.includes(finish) && !r.after.held && !r.next.held && !r.nextToasts.includes(finish)), ran.filter((r) => r.toasts.includes(finish) || r.after.held || r.next.held || r.nextToasts.includes(finish)).map(say));
const nextActs = (r) => !r.after.top || r.next.top !== r.after.top || r.next.open.length < r.after.open.length;
const selAsAlone = (r) => r.after.sel === alone[r.layer]?.after?.sel;
check('a cut press lands nothing: the selection after the release is the one Escape alone leaves from the same start (the Escape and the click select nothing; what the pointerdown did stays)', ran.every(selAsAlone), ran.filter((r) => !selAsAlone(r)).map(say));
check('no cell started elsewhere than its layer kind declared (wrong start)', !rows.some((r) => /wrong start/.test(r.error || '')), rows.filter((r) => /wrong start/.test(r.error || '')).map((r) => [r.layer, r.target, r.way, r.error]));
check('his next key acts: Esc closes the top layer or goes back from it, j moves', ran.every(nextActs), ran.filter((r) => !nextActs(r)).map(say));
check('(listed for reading) each cell', true, ran.map((r) => [r.layer, r.target, r.way, r.label, r.after.open, r.sent, r.toasts]));

// A generated check never skips in silence.
const mayNotRun = [
  { why: 'the layer covers that target (its shade or its box is there)', is: (r) => /the layer covers/.test(r.na || '') },
  { why: 'the target is not on screen under that layer (a view in place of the columns, or a layer with no button)', is: (r) => /^no .* on screen$/.test(r.na || '') },
  { why: "with no layer there is no layer's button", is: (r) => r.na === 'no layer is open' },
];
const notRun = rows.filter((r) => r.na || r.error);
const unlisted = notRun.filter((r) => !mayNotRun.some((x) => x.is(r)));
check(`every cell ran or is on the list of cells that may not run (${rows.length} meant, ${rows.length - notRun.length} ran, ${notRun.length} did not run: ${mayNotRun.map((x) => `${notRun.filter((r) => x.is(r)).length} as ${x.why}`).join('; ')})`, !unlisted.length, unlisted.map((r) => [r.layer, r.target, r.way, r.na || r.error]));
check('(listed for reading) cells not run', true, notRun.map((r) => [r.layer, r.target, r.way, r.na || r.error]));
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
