// press-gone: a press his release never ends, ended by what is no release
// (page.js, pressGone): his window's blur (another window takes the
// focus), the page hidden (another tab), a pointercancel (a finger's
// touch turned into a scroll), his mouse moving with no button down (he
// let go outside the window), and another pointer's pointerdown (a
// finger while the mouse is down). Pressed outside each layer on each
// kind of target, with and without a key while the button is down: with
// a layer still open the cursor is in the top one, nothing holds, no
// banner says "slk moved on its own." (nothing of slk's moved), nothing is
// sent, and his next key acts. A blur and a visibilitychange a script
// sends during a press are not his: the press goes on, and its release and
// click act as the same press's do with no such event. Invented content.
import { check, done, deadlineIn, sleep, windowAway } from './lib.mjs';
import { reset, caughtUp } from './holdwalk/table.mjs';
import { layers, page, js, s, state, isOpen } from './layers/setup.mjs';

deadlineIn(+(process.env.PG_DEADLINE || 6_000_000));
state.refuse = () => false;
class NA extends Error {}
const quiet = new Set(['older', 'seen', 'look', 'typing', 'read', 'draft', 'draft-preview', 'emoji-list', 'forward-list', 'message-more', 'jump-list', 'complete-list', 'people-list', 'profile', 'shortcut-list']);
const onlyLayers = process.env.PG_LAYERS ? process.env.PG_LAYERS.split(',') : null;
const onlyWays = process.env.PG_WAYS ? process.env.PG_WAYS.split(',') : null;
const finish = 'Finish the click first.';

const center = (selector) => js(`(() => { for (const e of document.querySelectorAll(${JSON.stringify(selector)})) { const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue; const x = Math.round(r.left + Math.min(r.width / 2, 40)), y = Math.round(r.top + Math.min(r.height / 2, 8)); const c = e.closest('.stream')?.getBoundingClientRect(); if (c && (y < c.top + 4 || y > c.bottom - 4)) continue; const h = document.elementFromPoint(x, y); if (h && (e === h || e.contains(h))) return [x, y]; } return null; })()`);
const keylineGap = () => js(`(() => { const k = document.getElementById('keyline'); const r = k.getBoundingClientRect(); for (let x = Math.round(r.right) - 4; x > r.left; x -= 6) { const e = document.elementFromPoint(x, Math.round(r.top + r.height / 2)); if (e && k.contains(e) && !e.closest('button, a, input, kbd, [role=button], .hint, .toast')) return [x, Math.round(r.top + r.height / 2)]; } return null; })()`);
const listGap = () => js(`(() => { const l = document.getElementById('list'); if (!l) return null; const r = l.getBoundingClientRect(); const x = Math.round(r.left + r.width / 2); const run = []; for (let y = Math.round(r.bottom) - 6; y > r.top; y -= 4) { if (document.elementFromPoint(x, y) === l) run.push(y); else if (run.length >= 12) break; else run.length = 0; } return run.length >= 12 ? [x, run[Math.floor(run.length / 2)]] : null; })()`);
// The kinds of target a press lands on outside a layer.
const targets = {
  'a channel message': () => center('#col-chan .stream-in article.msg ~ article.msg .body p'),
  'a link in a message': () => center('#col-chan .stream-in article.msg .body a[href]'),
  // Controls that take the cursor at his press's down, as a link and a box do.
  'a reaction in a message': () => center('#col-chan .stream-in article.msg .reacts .react'),
  "a message's Block Kit button": () => center('#col-chan .stream-in article.msg button.btn'),
  "the thread's title": () => center('#head .head-in'),
  "the thread's reply box": () => center('#box'),
  'the key line': keylineGap,
  "the channel list's empty space": listGap,
};
// Who is at a point: the top layer's own element, or what is outside it.
const inLayer = (xy) => js(`(() => { const e = document.elementFromPoint(${xy[0]}, ${xy[1]}); const t = slk.top(); return !!e && !!t?.el?.()?.contains(e); })()`);
// Chrome moves a finger's touch onto a control within a few px (touch
// adjustment): a finger's point keeps 12 px from the top layer's box.
const clearOfLayer = (xy) => js(`(() => { const [x, y] = ${JSON.stringify(xy)}; const r = slk.top()?.el?.()?.getBoundingClientRect(); if (!r?.width) return [x, y]; let [nx, ny] = [x, y]; if (x < r.left && x > r.left - 12) nx = r.left - 12; if (x > r.right && x < r.right + 12) nx = r.right + 12; if (y < r.top && y > r.top - 12) ny = r.top - 12; if (y > r.bottom && y < r.bottom + 12) ny = r.bottom + 12; return [Math.round(nx), Math.round(ny)]; })()`);
const here = () => js(`(() => { const a = document.activeElement; const t = slk.top(); const b = document.getElementById('held'); return { open: slk.layers.filter((l) => l.open()).map((l) => l.name), top: t?.name || '', draws: !!t && !t.drawsNothing && !!t.el?.(), inTop: !!t?.el?.()?.contains(a), on: !a || a === document.body ? 'the body' : a.tagName + (a.id ? '#' + a.id : ''), held: slk.holding(), banner: b && !b.hidden ? b.textContent.replace(/\\s+/g, ' ').trim().slice(0, 200) : '', pressOn: slk.pressOn(), sel: [...document.querySelectorAll('article.msg.sel')].map((m) => m.id).join() }; })()`);
const spy = () => js('(window.__toasts = [], window.__toastOwn || (window.__toastOwn = slk.toast, slk.toast = (...a) => (window.__toasts.push(String(a[0])), window.__toastOwn(...a))), 0)');
const toasts = () => js('window.__toasts.slice()');
const mouse = (type, xy, buttons) => page.cdp('Input.dispatchMouseEvent', { type, x: xy[0], y: xy[1], button: type === 'mouseMoved' ? (buttons ? 'left' : 'none') : 'left', buttons, clickCount: type === 'mouseMoved' ? 0 : 1 });
const touch = (type, pts) => page.cdp('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i + 1 })) });
const keyJ = async () => {
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'j', code: 'KeyJ', windowsVirtualKeyCode: 74, text: 'j', unmodifiedText: 'j' });
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'j', code: 'KeyJ', windowsVirtualKeyCode: 74 });
};
// Each way: how the press goes down, and what ends it.
const ways = {
  // His window's blur first, the cursor in place, then the page hidden
  // (lib's windowAway): the blur alone ends the press.
  'another tab to the front (the window\'s blur, then the page hidden)': { finger: false, end: async (xy, other, r) => { r.atBlur = (await windowAway(page, js)).atBlur; } },
  'a pointercancel': { finger: true, end: async () => { await touch('touchCancel', []); } },
  // A move inward: the key line's point is 4 px from the window's right
  // edge, and a move out of the window reaches no page.
  'his mouse moves with no button down': { finger: false, end: async (xy) => { await mouse('mouseMoved', [xy[0] - 6, xy[1] - 4], 0); } },
  "another pointer's pointerdown": { finger: false, end: async (xy, other) => { page.refusedPress('a second pointer while a press stands: "Finish the click first."'); await touch('touchStart', [other]); await sleep(60); await touch('touchEnd', []); } },
};

const settings = [{ name: 'no layer', open: async () => {} }, ...layers].filter((l) => !onlyLayers || onlyLayers.includes(l.name));
const rows = [];
const meant = [];
async function fresh(l) {
  await page.size(1440, 900);
  state.drop = new Set();
  await reset({ thread: true, w: 1440 });
  for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
  await l.open();
  await caughtUp();
  await sleep(150);
  for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
  if (l.name !== 'no layer' && !(await isOpen(l.name))) throw new Error(`${l.name} did not open`);
  await js('slk.seenPaint?.() || 0');
}
for (const l of settings) {
  for (const [tn, target] of Object.entries(targets)) {
    for (const [wn, way] of Object.entries(ways)) {
      if (onlyWays && !onlyWays.some((w) => wn.includes(w))) continue;
      for (const withKey of [false, true]) {
        const r = { layer: l.name, target: tn, way: wn, key: withKey };
        meant.push(r);
        try {
          await fresh(l);
          let xy = await target();
          if (!xy) throw new NA(`no ${tn} on screen`);
          if (await inLayer(xy)) throw new NA(`the layer covers ${tn}`);
          if (way.finger) xy = await clearOfLayer(xy);
          const other = (await center('#col-main .stream-in article.msg .body p')) || [700, 300];
          await spy();
          const n0 = s.posts.length;
          r.before = await here();
          if (way.finger) await touch('touchStart', [xy]);
          else {
            await mouse('mouseMoved', xy, 0);
            await mouse('mousePressed', xy, 1);
          }
          await sleep(150);
          if (withKey) {
            await keyJ();
            await sleep(100);
          }
          r.during = await here();
          r.duringToasts = await toasts();
          await spy();
          await way.end(xy, other, r);
          await sleep(200);
          // The button Chrome still holds down: its release, after the
          // press is gone, lands nothing.
          if (!way.finger && wn !== 'his mouse moves with no button down') await mouse('mouseReleased', xy, 0);
          await sleep(150);
          await caughtUp();
          r.after = await here();
          r.toasts = await toasts();
          // What the press sent, before his next key (Esc under the form
          // asks slk to close it: form-close).
          r.sent = s.posts.slice(n0).filter((p) => !quiet.has(p.type)).map((p) => p.type);
          // His next key: Esc in a layer (it closes the layer or goes
          // back), else j.
          await spy();
          if (r.after.top) await page.key('Escape');
          else await keyJ();
          await sleep(250);
          await caughtUp();
          r.next = await here();
          r.nextToasts = await toasts();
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
}
const ran = rows.filter((r) => !r.na && !r.error);
const fail = (pred) => ran.filter(pred).map((r) => [r.layer, r.target, r.way, r.key ? 'with a key' : 'no key', r.after, r.next?.banner || r.after?.banner]);
check(`the press is over: it ended at what ended it (${ran.length} cells)`, !fail((r) => r.after.pressOn).length, fail((r) => r.after.pressOn));
const awayBad = (r) => r.way.startsWith('another tab') && (!r.atBlur?.length || r.atBlur[0] !== false);
check(`another tab to the front: the window's blur alone ends the press, before the page is hidden (${ran.filter((r) => r.way.startsWith('another tab')).length} cells)`, !fail(awayBad).length && (ran.some((r) => r.way.startsWith('another tab')) || (onlyWays && !onlyWays.some((w) => 'another tab'.includes(w)))), ran.filter(awayBad).map((r) => [r.layer, r.target, r.key, r.atBlur]));
check('with a layer still open, the cursor is in the top one', !fail((r) => r.after.top && r.after.draws && !r.after.inTop).length, fail((r) => r.after.top && r.after.draws && !r.after.inTop));
check('nothing holds after the press is gone, nor at his next key', !fail((r) => r.after.held || r.next.held).length, fail((r) => r.after.held || r.next.held));
check('no banner says "slk moved on its own." where slk moved nothing', !fail((r) => /slk moved on its own/.test(r.after.banner + r.next.banner)).length, fail((r) => /slk moved on its own/.test(r.after.banner + r.next.banner)));
check('a press gone sends nothing', !fail((r) => r.sent.length).length, fail((r) => r.sent.length).map((x, i) => [...x, ran.filter((r) => r.sent.length)[i].sent]));
const nextActs = (r) => !r.nextToasts.includes(finish) && (!r.after.top || r.next.top !== r.after.top || r.next.open.length < r.after.open.length);
check('his next key acts: Esc closes the top layer or goes back from it, j moves; never "Finish the click first."', !fail((r) => !nextActs(r)).length, fail((r) => !nextActs(r)));

// A blur and a visibilitychange a script sends are not his.
const untrusted = [];
const scriptLayers = settings.filter((x) => ['no layer', 'delete', 'more'].includes(x.name));
// A shard that names its ways (PG_WAYS) runs these only when it names "script".
const scriptRuns = !onlyWays || onlyWays.includes('script');
for (const l of scriptLayers) meant.push({ layer: l.name, target: 'a channel message', way: "a script's blur and visibilitychange", key: false, ...(scriptRuns ? {} : { na: 'left to another shard (PG_WAYS)' }) });
if (scriptRuns) {
  for (const l of scriptLayers) {
    const out = {};
    for (const synthetic of [false, true]) {
      const r = { layer: l.name, synthetic };
      try {
        await fresh(l);
        const xy = await targets['a channel message']();
        if (!xy) throw new Error('no channel message on screen');
        await spy();
        await mouse('mouseMoved', xy, 0);
        await mouse('mousePressed', xy, 1);
        await sleep(150);
        if (synthetic) {
          await js("(dispatchEvent(new Event('blur')), Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }), document.dispatchEvent(new Event('visibilitychange')), delete document.hidden, 0)");
          await sleep(100);
        }
        r.pressOn = await js('slk.pressOn()');
        await mouse('mouseReleased', xy, 0);
        await sleep(300);
        await caughtUp();
        r.after = await here();
        r.toasts = await toasts();
      } catch (e) {
        r.error = String(e.stack || e).slice(0, 300);
      }
      out[synthetic] = r;
      console.log('INFO', JSON.stringify(r));
    }
    const same = (a, b) => JSON.stringify([a.open, a.sel, a.held, a.on]) === JSON.stringify([b.open, b.sel, b.held, b.on]);
    untrusted.push([l.name, out[true], out[false], !out[true].error && !out[false].error && out[true].pressOn && same(out[true].after, out[false].after)]);
  }
  check(`a script's blur and visibilitychange during a press change nothing: the press goes on, and its release and click do what they do with no such event (${untrusted.length} layers)`, untrusted.length === scriptLayers.length && untrusted.every((u) => u[3]), untrusted.filter((u) => !u[3]));
}

// A generated check never skips in silence.
const mayNotRun = [
  { why: 'the layer covers that target (its shade or its box is there)', is: (r) => /the layer covers/.test(r.na || '') },
  { why: 'the target is not on screen under that layer (a view in place of the columns)', is: (r) => /^no .* on screen$/.test(r.na || '') },
  { why: "the script's cells are left to another shard (PG_WAYS)", is: (r) => r.na === 'left to another shard (PG_WAYS)' },
];
const notRun = [...rows, ...meant.filter((r) => r.way === "a script's blur and visibilitychange" && r.na)].filter((r) => r.na || r.error);
const unlisted = notRun.filter((r) => !mayNotRun.some((x) => x.is(r)));
check(`every cell ran or is on the list of cells that may not run (${meant.length} meant, ${meant.length - notRun.length} ran, ${notRun.length} did not run: ${mayNotRun.map((x) => `${notRun.filter((r) => x.is(r)).length} as ${x.why}`).join('; ')})`, !unlisted.length, unlisted.map((r) => [r.layer, r.target, r.way, r.na || r.error]));
check('(listed for reading) cells not run', true, notRun.map((r) => [r.layer, r.target, r.way, r.key, r.na || r.error]));
done();
