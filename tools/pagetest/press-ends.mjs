// A press ends even when none of the events that usually end it comes
// (page.js, pressDown): the click, auxclick or contextmenu after its
// pointerup, or, with none, its own end a moment after the pointerup
// (a drag onto delete's Yes, a press whose message slk removes while the
// button is down, two fingers at once); a move of his pointer with no
// button down (released over a frame: the page has none of its own, so
// the cell puts one in); a pointercancel (a touch that scrolls). With no
// layer open, More open and delete's question open. After each, the
// press is over at once, and his next key acts as any key does: no
// "Finish the click first.", no hold. Run on lib.mjs's stub and headless
// Chrome; invented content.
import { check, done, deadlineIn, sleep } from './lib.mjs';
import { reset, caughtUp } from './holdwalk/table.mjs';
import { layers, page, js, s, state, isOpen } from './layers/setup.mjs';

deadlineIn(1_200_000);
state.refuse = () => false;
const W = 1440, H = 900;
// Every pointer event that reaches the page, from a listener before its
// own: what each cell's press brought.
await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(() => { window.__ev = []; for (const ty of ['pointerdown', 'pointerup', 'pointercancel', 'mousedown', 'mouseup', 'click', 'auxclick', 'contextmenu', 'touchend']) addEventListener(ty, (e) => e.isTrusted && window.__ev.push(ty), true); })()` });
await page.cdp('Page.reload', {});
await sleep(1500);
const toastSpy = () => js(`(() => { window.__toasts = []; window.__ev = []; if (!window.__toastSpy) { window.__toastSpy = 1; const t = slk.toast; slk.toast = (x, k) => (window.__toasts.push(String(x)), t.call(slk, x, k)); } return 0; })()`);
const center = (q) => js(`(() => { for (const e of document.querySelectorAll(${JSON.stringify(q)})) { const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue; const x = Math.round(r.left + Math.min(r.width / 2, 40)), y = Math.round(r.top + Math.min(r.height / 2, 8)); const at = document.elementFromPoint(x, y); if (at && (e.contains(at) || at.contains(e))) return [x, y]; } return null; })()`);
const M = (type, xy, o = {}) => page.cdp('Input.dispatchMouseEvent', { type, x: xy[0], y: xy[1], button: o.button || (type === 'mouseMoved' ? (o.buttons ? 'left' : 'none') : 'left'), buttons: o.buttons ?? (type === 'mousePressed' ? 1 : 0), clickCount: type === 'mouseMoved' ? 0 : 1 });
const T = (type, pts) => page.cdp('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i + 1 })) });
const dragTo = async (a, b, release = true) => {
  await M('mouseMoved', a);
  await M('mousePressed', a);
  for (let i = 1; i <= 5; i++) {
    await M('mouseMoved', [Math.round(a[0] + ((b[0] - a[0]) * i) / 5), Math.round(a[1] + ((b[1] - a[1]) * i) / 5)], { buttons: 1 });
    await sleep(30);
  }
  if (release) await M('mouseReleased', b);
};
const anyMsg = () => center('#col-chan .stream-in article.msg .body p');
const otherMsg = () => center('#col-main .stream-in article.msg .body p');
const layerButton = () => js(`(() => { const el = slk.top()?.el?.(); if (!el) return null; for (const e of el.querySelectorAll('button')) { const r = e.getBoundingClientRect(); if (!r.width) continue; const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2); if (e.contains(document.elementFromPoint(x, y))) return [x, y]; } return null; })()`);
const touch = async () => {
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
};
const untouch = () => page.cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
class NA extends Error {}
// Each case presses and lets go; what it says is how the press ends.
const cases = {
  "a drag from a channel message onto the layer's button": { layer: true, noClick: (layer) => layer === 'delete', run: async () => {
    const b = await layerButton();
    if (!b) throw new NA('no layer button');
    await dragTo(await anyMsg(), b);
  } },
  'a press whose message slk removes while the button is down': { noClick: () => true, run: async (r) => {
    // The first message his pointer can reach: in the pinned look's narrower
    // column the stream's first one can sit under the channel's head.
    const id = await js("[...document.querySelectorAll('#col-chan .stream-in article.msg')].find((m) => { const p = m.querySelector('.body p'); if (!p) return false; const r = p.getBoundingClientRect(); const at = document.elementFromPoint(Math.round(r.left + Math.min(r.width / 2, 40)), Math.round(r.top + Math.min(r.height / 2, 8))); return !!at && (p.contains(at) || at.contains(p)); })?.id || ''");
    const xy = await center(`[id="${id}"] .body p`);
    if (!xy) throw new NA('no message');
    await M('mouseMoved', xy);
    await M('mousePressed', xy);
    await sleep(60);
    state.drop.add(id);
    s.push('channel');
    await sleep(400);
    r.goneBeforeUp = !(await js(`!!document.getElementById(${JSON.stringify(id)})`));
    await M('mouseReleased', xy);
  } },
  'two fingers at once': { noClick: () => true, run: async () => {
    await touch();
    // The second finger comes down while the first one's press stands: the
    // page refuses it with "Finish the click first." (page.js, gate), so
    // the lib's press wrapper is told this touch is refused at its start.
    page.refusedPress('two fingers at once: the second finger is refused while the first one\'s press stands');
    await T('touchStart', [await anyMsg(), await otherMsg()]);
    await sleep(80);
    await T('touchEnd', []);
    await untouch();
  } },
  'a press released over a frame, then a move back over the page with no button down': { run: async (r) => {
    await js("(() => { const f = document.createElement('iframe'); f.id = 'probe-frame'; f.srcdoc = '<p>embedded</p>'; f.style.cssText = 'position:fixed;left:620px;top:320px;width:220px;height:140px;z-index:99;border:0'; document.body.append(f); return 0; })()");
    await sleep(300);
    await dragTo(await anyMsg(), [700, 380]);
    await sleep(200);
    r.onOverFrame = await js('slk.pressOn()');
    await M('mouseMoved', [560, 380]);
    await M('mouseMoved', [550, 380]);
  } },
  'a touch that scrolls (pointercancel)': { run: async () => {
    await touch();
    const xy = await anyMsg();
    await T('touchStart', [xy]);
    for (let i = 1; i <= 6; i++) {
      await T('touchMove', [[xy[0], xy[1] - i * 20]]);
      await sleep(20);
    }
    await T('touchEnd', []);
    await untouch();
  } },
};
const settings = [{ name: 'no layer', open: async () => {} }, ...layers.filter((l) => ['more', 'delete'].includes(l.name))];
let dirty = false;
async function fresh() {
  await page.size(W, H);
  if (dirty) {
    dirty = false;
    await page.cdp('Page.reload', {});
    await sleep(1500);
  }
  state.drop = new Set();
  await reset({ thread: true, w: W });
  await page.endHold();
}
const rows = [];
const bad = { on: [], stuck: [], held: [], errors: [], noEnd: [] };
const ENDS = ['click', 'auxclick', 'contextmenu'];
for (const st of settings) {
  for (const [cn, c] of Object.entries(cases)) {
    if (c.layer && st.name === 'no layer') continue;
    const r = { layer: st.name, case: cn };
    try {
      await fresh();
      await st.open();
      await caughtUp();
      await sleep(150);
      for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
      if (st.name !== 'no layer' && !(await isOpen(st.name))) throw new NA('did not open');
      await js('slk.seenPaint() || 0');
      await toastSpy();
      const n0 = s.posts.length;
      await c.run(r);
      // A touch's own end waits the act's backstop (100 ms).
      await sleep(200);
      r.events = await js('window.__ev');
      r.on = await js('slk.pressOn()');
      if (r.on) bad.on.push([st.name, cn, r.events]);
      // The cells the rule is for: no click, auxclick or contextmenu after
      // the pointerup (delete's Yes is gone before its click would come).
      const lastUp = r.events.lastIndexOf('pointerup');
      if (c.noClick?.(st.name) && (lastUp < 0 || r.events.some((t, i) => ENDS.includes(t) && i > lastUp))) bad.noEnd.push([st.name, cn, r.events]);
      if (s.posts.slice(n0).length || cn.includes('removes')) dirty = true;
      // His next key, at once: j.
      r.heldBefore = await js('slk.holding()');
      for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
      await js('window.__toasts = []');
      await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'j', code: 'KeyJ', windowsVirtualKeyCode: 74, text: 'j', unmodifiedText: 'j' });
      await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'j', code: 'KeyJ', windowsVirtualKeyCode: 74 });
      await sleep(250);
      r.toasts = await js('window.__toasts');
      r.held = await js('slk.holding()');
      r.banner = r.held ? String((await page.banner())?.text || '').split('\n')[0] : '';
      if (r.toasts.some((t) => t.includes('Finish the click first'))) bad.stuck.push([st.name, cn, r.toasts, r.events]);
      if (r.held) bad.held.push([st.name, cn, r.banner, r.events]);
      await js("(document.getElementById('probe-frame')?.remove(), 0)");
    } catch (e) {
      if (e instanceof NA) r.na = e.message;
      else bad.errors.push([st.name, cn, String(e.message || e).slice(0, 200)]);
    }
    rows.push(r);
    console.log('INFO', JSON.stringify(r));
    await page.endHold();
  }
}
const ran = rows.filter((r) => !r.na && r.events);
check(`(listed for reading) each press's events: ${ran.length} cells`, true, ran.map((r) => [r.layer, r.case, r.events.join(' ')]));
check("delete's drag, the removed message's press and the two fingers each bring a pointerup and no click, auxclick or contextmenu after it", !bad.noEnd.length, bad.noEnd);
check(`each press is over 200 ms after he lets go (${ran.length} of ${settings.length * Object.keys(cases).length - 1} cells ran)`, ran.length === settings.length * Object.keys(cases).length - 1 && !bad.on.length, bad.on);
check('a press released over a frame stays on until his pointer moves over the page with no button down', ran.filter((r) => r.case.includes('frame')).every((r) => r.onOverFrame === true), ran.filter((r) => r.case.includes('frame')).map((r) => [r.layer, r.onOverFrame]));
check('his next key, at once, is no "Finish the click first."', !bad.stuck.length, bad.stuck);
check('and holds nothing', !bad.held.length, bad.held);
check('no cell errors', !bad.errors.length, bad.errors);
done();
