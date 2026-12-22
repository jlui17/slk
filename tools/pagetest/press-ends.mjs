// A press ends even when none of the events that usually end it comes
// (page.js, pressDown): the click, auxclick or contextmenu after its
// pointerup, or, with none, its own end a moment after the pointerup
// (a drag onto delete's Yes, a press whose message slk removes while the
// button is down, two fingers at once); a move of his pointer with no
// button down (released over a frame: the page has none of its own, so
// the cell puts one in); a pointercancel (a touch that scrolls). With no
// layer open, More open and delete's question open. After each, the
// press is over at once, and his next key acts as any key does: no
// "Finish the click first.", no hold.
// A press is also cut while his button is down (page.js, pressGone and
// escapeCutsPress): by Escape, which does what Escape alone does (it
// closes the top layer at its keydown); by another tab to the front (his
// window's blur alone ends it, before the page is hidden), also after
// his key during it; by another pointer's pointerdown. A cut press's release and click land nothing:
// pressed on the top layer's first button (delete's Delete, More's first
// row) or on a message's Block Kit button, nothing is sent but what
// Escape alone sends. A blur and a visibilitychange a script sends are
// not his: the press goes on, and its release acts. Run on lib.mjs's
// stub and headless Chrome; invented content.
import { check, done, deadlineIn, sleep, windowAway } from './lib.mjs';
import { reset, caughtUp, reload } from './holdwalk/table.mjs';
import { layers, page, js, s, state, isOpen } from './layers/setup.mjs';

deadlineIn(1_200_000);
state.refuse = () => false;
const W = 1440, H = 900;
// What the page sends that is no act of his (slk.post's housekeeping).
const quiet = new Set(['seen', 'look', 'typing', 'read', 'draft', 'draft-preview', 'emoji-list', 'forward-list', 'message-more', 'jump-list', 'complete-list', 'people-list', 'profile', 'shortcut-list', 'older']);
// Every pointer event that reaches the page, from a listener before its
// own: what each cell's press brought.
await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(() => { window.__ev = []; for (const ty of ['pointerdown', 'pointerup', 'pointercancel', 'mousedown', 'mouseup', 'click', 'auxclick', 'contextmenu', 'touchend']) addEventListener(ty, (e) => e.isTrusted && window.__ev.push(ty), true); })()` });
await reload();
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
// A message's Block Kit button outside the top layer: a press on it that
// lands sends its action.
const blockButton = () => js(`(() => { const top = slk.top()?.el?.(); for (const e of document.querySelectorAll('#col-chan .stream-in article.msg button.btn')) { const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue; const x = Math.round(r.left + Math.min(r.width / 2, 40)), y = Math.round(r.top + r.height / 2); const at = document.elementFromPoint(x, y); if (at && e.contains(at) && !top?.contains(at)) return [x, y]; } return null; })()`);
const openLayers = () => js('slk.layers.filter((l) => l.open()).map((l) => l.name)');
const touch = async () => {
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
};
const untouch = () => page.cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
const escape = async () => {
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
};
// pressDown puts his mouse's button down at xy, and leaves it there.
const pressDown = async (xy) => {
  await M('mouseMoved', xy);
  await M('mousePressed', xy);
  await sleep(150);
};
class NA extends Error {}
// Each case presses and lets go; what it says is how the press ends.
// layer: only with a layer open; noLayer: only with none.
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
  // What Escape does with no press, from the same start: what the cut
  // presses below are compared with.
  'Escape alone, with no press': { alone: true, run: async (r) => {
    await escape();
    await sleep(150);
    r.openDuring = await openLayers();
  } },
  "Escape while the button is down, on the top layer's first button or a message's Block Kit button": { cut: true, run: async (r) => {
    const xy = (await layerButton()) || (await blockButton());
    if (!xy) throw new NA('no button to press');
    await pressDown(xy);
    r.onBefore = await js('slk.pressOn()');
    await escape();
    await sleep(150);
    r.openDuring = await openLayers();
    await M('mouseReleased', xy);
  } },
  "another tab to the front while the button is down on a message's Block Kit button (the window's blur, then the page hidden)": { cut: true, run: async (r) => {
    const xy = await blockButton();
    if (!xy) throw new NA('no Block Kit button outside the layer');
    await pressDown(xy);
    r.onBefore = await js('slk.pressOn()');
    r.atBlur = (await windowAway(page, js)).atBlur;
    await M('mouseReleased', xy);
  } },
  // His key during the press of a button (whose down moved no cursor)
  // lets the press go on to its release (page.js, pressGoesOn); another
  // tab in front ends it all the same.
  "his j, then another tab to the front, while the button is down on a message's Block Kit button": { cut: true, run: async (r) => {
    const xy = await blockButton();
    if (!xy) throw new NA('no Block Kit button outside the layer');
    await pressDown(xy);
    r.onBefore = await js('slk.pressOn()');
    await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'j', code: 'KeyJ', windowsVirtualKeyCode: 74, text: 'j', unmodifiedText: 'j' });
    await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'j', code: 'KeyJ', windowsVirtualKeyCode: 74 });
    await sleep(100);
    r.atBlur = (await windowAway(page, js)).atBlur;
    await M('mouseReleased', xy);
  } },
  "another pointer's pointerdown while the button is down on a message's Block Kit button": { cut: true, run: async (r) => {
    const xy = await blockButton();
    if (!xy) throw new NA('no Block Kit button outside the layer');
    await pressDown(xy);
    r.onBefore = await js('slk.pressOn()');
    page.refusedPress('a second pointer while a press stands: "Finish the click first."');
    await T('touchStart', [(await otherMsg()) || [700, 300]]);
    await sleep(60);
    await T('touchEnd', []);
    // Chrome sends the mouse no click after another pointer's press, so
    // what tells the press ended is the page's own word, before the release.
    r.onAfterOther = await js('slk.pressOn()');
    await M('mouseReleased', xy);
  } },
  "a script's blur and visibilitychange while the button is down on a message's Block Kit button": { noLayer: true, run: async (r) => {
    const xy = await blockButton();
    if (!xy) throw new NA('no Block Kit button');
    await pressDown(xy);
    await js("(dispatchEvent(new Event('blur')), Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }), document.dispatchEvent(new Event('visibilitychange')), delete document.hidden, 0)");
    await sleep(100);
    r.onAfterScript = await js('slk.pressOn()');
    await M('mouseReleased', xy);
  } },
};
const settings = [{ name: 'no layer', open: async () => {} }, ...layers.filter((l) => ['more', 'delete'].includes(l.name))];
const runs = (st, c) => !(c.layer && st.name === 'no layer') && !(c.noLayer && st.name !== 'no layer');
const meant = settings.reduce((n, st) => n + Object.values(cases).filter((c) => runs(st, c)).length, 0);
let dirty = false;
async function fresh() {
  if ((await js('innerWidth + "x" + innerHeight')) !== `${W}x${H}`) await page.size(W, H);
  if (dirty) {
    dirty = false;
    await reload();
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
    if (!runs(st, c)) continue;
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
      await caughtUp();
      r.events = await js('window.__ev');
      r.on = await js('slk.pressOn()');
      if (r.on) bad.on.push([st.name, cn, r.events]);
      r.openAfter = await openLayers();
      r.sent = s.posts.slice(n0).filter((p) => !quiet.has(p.type)).map((p) => p.type);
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
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 2, y: 2, button: 'left', buttons: 0, clickCount: 1 }).catch(() => {});
    await page.endHold();
  }
}
const ran = rows.filter((r) => !r.na && r.events);
check(`(listed for reading) each press's events: ${ran.length} cells`, true, ran.map((r) => [r.layer, r.case, r.events.join(' ')]));
check("delete's drag, the removed message's press and the two fingers each bring a pointerup and no click, auxclick or contextmenu after it", !bad.noEnd.length, bad.noEnd);
check(`each press is over 200 ms after he lets go (${ran.length} of ${meant} cells ran)`, ran.length === meant && !bad.on.length, [...bad.on, ...rows.filter((r) => r.na).map((r) => [r.layer, r.case, r.na])]);
check('a press released over a frame stays on until his pointer moves over the page with no button down', ran.filter((r) => r.case.includes('frame')).every((r) => r.onOverFrame === true), ran.filter((r) => r.case.includes('frame')).map((r) => [r.layer, r.onOverFrame]));
const cut = ran.filter((r) => cases[r.case].cut);
const alone = (r) => ran.find((a) => a.layer === r.layer && cases[a.case].alone);
check(`every cut cell pressed: his press was on when what cuts it came (${cut.length} cells)`, cut.length && cut.every((r) => r.onBefore === true), cut.filter((r) => r.onBefore !== true).map((r) => [r.layer, r.case, r.events]));
const escapes = cut.filter((r) => r.case.startsWith('Escape'));
const asAlone = (r) => JSON.stringify([r.openAfter, r.sent]) === JSON.stringify([alone(r)?.openAfter, alone(r)?.sent]);
check(`Escape during a press does what Escape alone does, at its keydown: the layers while his button is still down and after the release are where Escape alone leaves them, and the release and its click send nothing Escape alone does not (${escapes.length} cells)`, escapes.length === settings.length && escapes.every((r) => asAlone(r) && JSON.stringify(r.openDuring) === JSON.stringify(alone(r)?.openDuring)), escapes.filter((r) => !asAlone(r) || JSON.stringify(r.openDuring) !== JSON.stringify(alone(r)?.openDuring)).map((r) => [r.layer, { during: r.openDuring, after: r.openAfter, sent: r.sent }, { alone: alone(r) && [alone(r).openDuring, alone(r).openAfter, alone(r).sent] }]));
const gone = cut.filter((r) => !r.case.startsWith('Escape'));
check(`a press cut by another tab (with or without his key during it) or another pointer sends nothing: its release and click land nothing (${gone.length} cells)`, gone.length === settings.length * 3 && gone.every((r) => !r.sent.length), gone.filter((r) => r.sent.length).map((r) => [r.layer, r.case, r.sent, r.events]));
const others = gone.filter((r) => r.case.startsWith("another pointer's"));
check(`another pointer's pointerdown ends his press at once, while his button is still down (${others.length} cells)`, others.length === settings.length && others.every((r) => r.onAfterOther === false), others.map((r) => [r.layer, r.onAfterOther]));
const away = gone.filter((r) => r.case.startsWith('another tab'));
check(`another tab to the front: the window's blur alone ends the press, before the page is hidden (${away.length} cells)`, away.length === settings.length && away.every((r) => r.atBlur?.length && r.atBlur[0] === false), away.map((r) => [r.layer, r.atBlur]));
const scripted = ran.filter((r) => r.case.startsWith("a script's"));
check(`a script's blur and visibilitychange during a press are not his: the press goes on, and its release acts (the button's action is sent) (${scripted.length} cells)`, scripted.length === 1 && scripted.every((r) => r.onAfterScript === true && r.sent.length), scripted.map((r) => [r.layer, r.onAfterScript, r.sent]));
check('his next key, at once, is no "Finish the click first."', !bad.stuck.length, bad.stuck);
check('and holds nothing', !bad.held.length, bad.held);
check('no cell errors', !bad.errors.length, bad.errors);
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
