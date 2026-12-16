// press-late-click: a tap's click belongs to the press whose pointerup
// it follows, however late it comes (page.js, pressClickAgain: the
// press's act takes it again after its backstop): a click that comes 150
// or 400 ms after the finger lifts (the touchend's task busy) or under a
// 40x slower CPU does exactly what the same tap does when its click comes
// at once, with no layer and under every layer kind, whatever the tap
// does (acts, closes the layer only, closes it and acts, refused,
// swallowed); a key right after the touchend acts as that key alone does;
// a second tap after it acts. slk's change between the press's backstop
// and its late click is slk's own: one that moved his place holds with
// its cause and the click sends nothing; any other leaves the click doing
// what it does with no change. His real mouse moving between makes the
// click an act of its own; the touch's own mouse events do not.
// Every pointer, touch, mouse and key event that reaches the page is
// logged from a listener before the page's, with its pointerId and time.
// slk's change at its moment (part 4) is made by construction: the last
// touchend listener runs the press's backstop itself and gives slk's
// change right after it, so the order is the backstop, the change, then
// the click. With the page's own timer Chrome ran the click first in every
// try beside another run's load.
// A shard (TW_LAYERS) writes what its taps did to TW_SHARDS_DIR, and
// press-late-click-merge.mjs DIR checks the shards together.
// Invented content, the stub of layers/setup.mjs, headless Chrome.
import { check, reset, caughtUp } from './holdwalk/table.mjs';
import { done, deadlineIn, sleep } from './lib.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { layers, page, js, s, state, isOpen, sel } from './layers/setup.mjs';
import { assets } from './lib.mjs';

deadlineIn(+(process.env.TW_DEADLINE || 2_400_000));
state.refuse = () => false;
const W = 1440, H = 900;
const evSource = `(() => { window.__ev = []; window.__slowOnce = 0; const name = (t) => !t || !t.tagName ? String(t && t.nodeName) : t.tagName + (t.id ? '#' + t.id : '') + (t.className && typeof t.className === 'string' ? '.' + t.className.split(' ')[0] : ''); for (const ty of ['pointerdown', 'pointerup', 'pointercancel', 'mousedown', 'mouseup', 'click', 'auxclick', 'contextmenu', 'touchstart', 'touchend', 'touchcancel', 'keydown']) addEventListener(ty, (e) => e.isTrusted && window.__ev.push([ty, e.pointerType || '', e.pointerId ?? '', Math.round(performance.now()), name(e.target)]), true); addEventListener('touchend', () => { const ms = window.__slowOnce; if (!ms) return; window.__slowOnce = 0; const t = performance.now(); while (performance.now() - t < ms); window.__ev.push(['busy-end', '', '', Math.round(performance.now()), '']); }, { capture: true, passive: false }); })()`;
// slk's change at a set moment of a tap (part 4): its commit event is held
// while __holdCommits is on and given to the page's own listener when the
// check says; the commits the page then asks for are served from memory
// (__commitsBody, fetched by the check from the stub), so the page applies
// them in the task that gives the event, before the next input event.
// The page's press backstop and the change are logged among the events;
// __backstopNow runs the last backstop set at once, in place of its timer.
const slkSource = `(() => {
  const OwnES = window.EventSource;
  window.__held = [];
  window.EventSource = class extends OwnES {
    addEventListener(type, fn, opts) {
      if (type !== 'commit') return super.addEventListener(type, fn, opts);
      return super.addEventListener(type, (e) => (window.__holdCommits ? window.__held.push([fn, this, e.data]) : fn.call(this, e)), opts);
    }
  };
  window.__releaseCommits = () => {
    window.__holdCommits = false;
    for (const [fn, es, data] of window.__held.splice(0)) fn.call(es, new MessageEvent('commit', { data }));
    (window.__ev || []).push(['slk-change', '', '', Math.round(performance.now()), '']);
  };
  const ownFetch = window.fetch;
  window.fetch = function (url, ...rest) {
    if (window.__commitsBody && String(url).startsWith('commits?since=')) {
      const b = window.__commitsBody;
      window.__commitsBody = null;
      return Promise.resolve({ ok: true, json: () => Promise.resolve(JSON.parse(b)) });
    }
    return ownFetch.call(this, url, ...rest);
  };
  const ownST = window.setTimeout;
  window.setTimeout = function (fn, ms, ...rest) {
    if (typeof fn === 'function' && /backstopPress/.test(String(fn))) {
      const f = fn;
      fn = (...a) => {
        (window.__ev || []).push(['backstop', '', '', Math.round(performance.now()), '']);
        return f(...a);
      };
      const id = ownST.call(this, fn, ms, ...rest);
      window.__backstopNow = () => {
        window.__backstopNow = null;
        clearTimeout(id);
        fn();
      };
      return id;
    }
    return ownST.call(this, fn, ms, ...rest);
  };
  addEventListener('pointermove', (e) => e.isTrusted && e.pointerType === 'mouse' && (window.__ev || []).push(['mouse-move', '', '', Math.round(performance.now()), '']), true);
  // What lies under the press's point at its pointerdown and at its
  // click: the message and the link.
  const aim = (e) => { const t = document.elementFromPoint(e.clientX, e.clientY); return [t?.closest('article.msg')?.id || '', t?.closest('a[href]')?.href || ''].join(' '); };
  addEventListener('pointerdown', (e) => { if (e.isTrusted) [window.__aimDown, window.__aimDownCtl] = [aim(e), !!window.slk?.acting?.(e.target)]; }, true);
  addEventListener('click', (e) => {
    if (!e.isTrusted) return;
    [window.__aimClick, window.__aimClickCtl] = [aim(e), !!window.slk?.acting?.(e.target)];
    if (window.__changeVersion == null) return;
    window.__appliedAtClick = [...slk.parts.values()].some((p) => (p.seen || 0) >= window.__changeVersion);
  }, true);
})()`;
await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: slkSource });
await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: evSource });
await page.cdp('Page.reload', {});
await sleep(1500);
const toastSpy = () => js(`(() => { window.__toasts = []; window.__toastsAt = []; window.__ev = []; if (!window.__toastSpy) { window.__toastSpy = 1; const t = slk.toast; slk.toast = (x, k) => (window.__toasts.push(String(x)), (window.__toastsAt = window.__toastsAt || []).push([Math.round(performance.now()), String(x)]), t.call(slk, x, k)); } return 0; })()`);
// A target's point is 40 px into it, and 40 px clear of the layer on top:
// Chrome moves a tap that near onto the layer (its touch adjustment; a tap
// 8 px right of the presence menu went to the menu).
const center = (q) => js(`(() => { const l = slk.top?.()?.el?.()?.getBoundingClientRect(); for (const e of document.querySelectorAll(${JSON.stringify(q)})) { const r = e.getBoundingClientRect(); if (!r.width || !r.height || r.top < 60 || r.bottom > innerHeight - 60) continue; let x = Math.round(r.left + Math.min(r.width / 2, 40)); const y0 = Math.round(r.top + Math.min(r.height / 2, 8)); if (l && y0 > l.top - 40 && y0 < l.bottom + 40 && x > l.left - 40 && x < l.right + 40) x = Math.round(l.right + 40); if (x > r.right - 4) continue; const y = Math.round(r.top + Math.min(r.height / 2, 8)); const at = document.elementFromPoint(x, y); if (at && (e.contains(at) || at.contains(e))) return [x, y]; } return null; })()`);
const M = (type, xy) => page.cdp('Input.dispatchMouseEvent', { type, x: xy[0], y: xy[1], button: type === 'mouseMoved' ? 'none' : 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 });
const T = (type, pts) => page.cdp('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i + 1 })) });
const key = (k) => [page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: 'Key' + k.toUpperCase(), windowsVirtualKeyCode: k.toUpperCase().charCodeAt(0), text: k, unmodifiedText: k }), page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: 'Key' + k.toUpperCase(), windowsVirtualKeyCode: k.toUpperCase().charCodeAt(0) })];
class NA extends Error {}
// Two channel messages on screen, not selected and not the layer's: X and Y.
const twoMsgs = () => js(`(() => { const top = slk.top?.()?.el?.(); const out = []; for (const m of document.querySelectorAll('#col-chan .stream-in article.msg:not(.sel)')) { const p = m.querySelector('.body > p'); if (!p || (top && (top.contains(m) || m.contains(top)))) continue; const r = p.getBoundingClientRect(); if (r.top < 80 || r.bottom > innerHeight - 80 || !r.width) continue; out.push(m.id); if (out.length === 2) break; } return out; })()`);
const msgXY = (id) => center(`#col-chan [id="${id}"] .body > p`);
const threadXY = () => center('#col-main .stream-in article.msg:not(.sel) .body > p');
// A link in a channel message, not in the layer: its click opens it, so a
// late click that went by the press's own swallow would show.
const linkXY = () => center('#col-chan .stream-in article.msg .body a[href]');
// A point of the top layer's shade, 40 px clear of its panel.
const shadeXY = () => js(`(() => { const el = slk.top?.()?.el?.(); const sh = el?.parentElement; if (!el || !sh || sh === document.body) return null; const p = el.getBoundingClientRect(); for (const [x, y] of [[p.left - 60, p.top + 40], [p.right + 60, p.top + 40], [p.left + 40, p.bottom + 60], [p.left + 40, p.top - 60]]) { if (x < 4 || y < 4 || x > innerWidth - 4 || y > innerHeight - 4) continue; const at = document.elementFromPoint(Math.round(x), Math.round(y)); if (at === sh) return [Math.round(x), Math.round(y)]; } return null; })()`);
const tap = async (xy) => { await T('touchStart', [xy]); await sleep(40); await T('touchEnd', []); };
// Wait until a press at each point acts (slk.clickWaits), as a reader who
// looks before he clicks: a question that opened near them moved them.
const stillAt = async (...pts) => { for (const xy of pts) if (xy) await page.untilClickActs(xy); };
const snap = async () => ({
  chan: await js("document.querySelector('#col-chan article.msg.sel')?.id || ''"),
  main: await js("document.querySelector('#col-main article.msg.sel')?.id || ''"),
  open: await js('slk.layers.filter((l) => l.open()).map((l) => l.name)'),
  held: await js('slk.holding()'),
  pressOn: await js('slk.pressOn ? slk.pressOn() : null'),
});
const QUIET = ['look', 'seen', 'read', 'typing', 'draft', 'older'];
const onlyLayers = process.env.TW_LAYERS ? process.env.TW_LAYERS.split(',') : null;
const settings = [{ name: 'no layer', open: async () => {} }, ...layers].filter((l) => !onlyLayers || onlyLayers.includes(l.name));
let dirty = true;
// A link a tap opened is a tab of its own: closed, and the page in front.
const closeOtherTabs = async () => {
  const href = await js('location.href');
  for (const t of await page.tabs()) {
    if (t.url === href) continue;
    const port = new URL(t.webSocketDebuggerUrl || 'ws://127.0.0.1:0/').port;
    if (port && port !== '0') await fetch(`http://127.0.0.1:${port}/json/close/${t.id}`).catch(() => {});
  }
  await page.cdp('Page.bringToFront', {}).catch(() => {});
};
async function fresh() {
  await js('(window.__releaseCommits?.(), window.__changeVersion = null, window.__backstopNow = null, window.__commitsBody = null, 0)').catch(() => {});
  await page.cdp('Emulation.setCPUThrottlingRate', { rate: 1 });
  await closeOtherTabs();
  await page.size(W, H);
  if (dirty) {
    dirty = false;
    await page.cdp('Page.reload', {});
    await sleep(1500);
  }
  state.drop = new Set();
  try { await reset({ thread: true, w: W }); } catch (e) {
    console.log('INFO reset failed, reloading:', String(e).slice(0, 200));
    await page.cdp('Page.reload', {});
    await sleep(1500);
    await reset({ thread: true, w: W });
  }
  await page.endHold();
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
}
// One cell: fresh page, the setting's layer open, then run(r, ctx).
async function cell(st, name, run, pre, { needMsgs = true } = {}) {
  const r = { layer: st.name, case: name };
  try {
    await fresh();
    if (pre) await pre(r);
    await st.open();
    await caughtUp();
    await sleep(150);
    for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
    if (st.name !== 'no layer' && !(await isOpen(st.name))) throw new Error(`${st.name} did not open`);
    await js('slk.seenPaint() || 0');
    const [X, Y] = await twoMsgs();
    if (needMsgs && (!X || !Y)) throw new NA('no two channel messages on screen');
    r.X = X; r.Y = Y;
    // A thread message, not selected and not the layer's: slk removing it
    // moves nothing in the channel (the channel's messages all fit on
    // screen, so none is out of view).
    const far = await js(`(() => { const top = slk.top?.()?.el?.(); return [...document.querySelectorAll('#col-main .stream-in article.msg:not(.sel)')].reverse().find((m) => !(top && (top.contains(m) || m.contains(top))) && m.id !== slk.top?.()?.msg?.id)?.id || ''; })()`);
    const ctx = { X, Y, far, xX: X && (await msgXY(X)), xY: Y && (await msgXY(Y)), xZ: await threadXY(), xL: await linkXY(), xS: await shadeXY() };
    if (needMsgs && (!ctx.xX || !ctx.xY)) throw new NA('a target is covered');
    await toastSpy();
    r.before = await snap();
    const n0 = s.posts.length, tabs0 = (await page.tabs()).length;
    await run(r, ctx);
    await sleep(900);
    await page.cdp('Emulation.setCPUThrottlingRate', { rate: 1 });
    r.after = await snap();
    r.toasts = await js('window.__toasts');
    r.banner = r.after.held ? String((await page.banner())?.text || '').replace(/\n+/g, ' / ').slice(0, 300) : '';
    r.cause = r.after.held ? await js("document.getElementById('held')?.dataset?.cause || ''") : '';
    r.toastsAt = await js('window.__toastsAt || []');
    r.sent = s.posts.slice(n0).map((p) => p.type).filter((t) => !QUIET.includes(t));
    r.tabs = (await page.tabs()).length - tabs0;
    r.events = await js('window.__ev');
    r.aim = await js('[window.__aimDown, window.__aimClick]');
    if (r.sent.length || r.tabs) dirty = true;
    // The first click's delay after its pointerup.
    const up = r.events.find((e) => e[0] === 'pointerup' && e[1] === 'touch');
    const ck = up && r.events.find((e) => e[0] === 'click' && e[3] >= up[3]);
    r.clickAfterUp = up && ck ? ck[3] - up[3] : null;
  } catch (e) {
    if (e instanceof NA) r.na = e.message;
    else r.error = String(e).slice(0, 200);
  }
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: false }).catch(() => {});
  console.log('INFO', JSON.stringify(r));
  await page.endHold();
  return r;
}
const short = (r) => r.na ? `not run: ${r.na}` : r.error ? `ERROR ${r.error}` : `click ${r.clickAfterUp} ms after up | chan ${r.before?.chan === r.X ? 'X' : r.before?.chan === r.Y ? 'Y' : r.before?.chan}->${r.after?.chan === r.X ? 'X' : r.after?.chan === r.Y ? 'Y' : r.after?.chan} | open ${JSON.stringify(r.before?.open)}->${JSON.stringify(r.after?.open)} | sent ${JSON.stringify(r.sent)} | tabs ${r.tabs} | held ${r.after?.held} ${r.cause || ''} ${r.banner} | toasts ${JSON.stringify(r.toastsAt?.map(([t, x]) => x) ?? r.toasts)} | events ${(r.events || []).filter((e) => ['pointerdown', 'pointerup', 'keydown', 'busy-end', 'click'].includes(e[0])).map((e) => `${e[0]}${e[2] !== '' ? '#' + e[2] : ''}@${e[3] - (r.events[0]?.[3] || 0)}`).join(' ')}`;
// One result for a press: held, with no toast; or told once, with no
// hold (page.js, refuse); or, outside a layer whose outsidePress row is
// "closes it", the layer closed and nothing else (its click lands
// nothing, as at once).
const refusals = (r) => (r.toasts || []).filter((t) => /The page moved/.test(t)).length;
const closedOnly = (r) => outsidePress[r.layer] === 'closes it' && !!r.before?.open?.includes(r.layer) && !r.after.open?.includes(r.layer) && !r.after.held && !refusals(r);
const oneResult = (r) => closedOnly(r) || (r.after.held ? refusals(r) === 0 : refusals(r) === 1);
const outcome = (r) => r.na || r.error ? null : JSON.stringify([r.after.chan === r.X ? 'X' : r.after.chan === r.Y ? 'Y' : r.after.chan === r.before.chan ? 'same' : r.after.chan, r.after.open, r.after.held, r.sent, r.tabs, (r.toasts || []).some((t) => /The page moved/.test(t)) ? 'refused' : '']);
const pageJS = fs.readFileSync(path.join(assets, 'page.js'), 'utf8');
const outsidePress = Object.fromEntries([...pageJS.match(/^const outsidePress = \{\n([\s\S]*?)^\};/m)[1].matchAll(/(?:'([a-z-]+)'|\b([a-z]+)):\s*'([a-z ]+)'/g)].map((m) => [m[1] || m[2], m[3]]));
// A tap's targets: a channel message and a link. A press is refused
// under the remove-preview and join questions ("The page moved."): those
// cells are the refused kind.
const TARGETS = ['X', 'a link', 'a link changed under the press'];
// Under a layer whose press outside keeps the cursor (the form), what lies
// outside it is its shade over the page: a tap there is swallowed.
const SHADE = 'the shade outside the layer';
const targetsOf = (st) => (outsidePress[st.name] === 'keeps the cursor' ? [...TARGETS, SHADE] : TARGETS);
const CHANGED = 'https://example.com/changed-under-the-press';
const want = new Set((process.env.TW_PARTS || 'late,key,second,slk').split(','));
const rows = { late: [], key: [], second: [], slk: [], after: [], note: [], hover: [] };

// 1. A touch whose click comes late.
if (want.has('late')) {
  for (const st of settings) {
    for (const on of targetsOf(st)) {
      for (const how of ['busy 0', 'busy 150', 'busy 400', 'CPU 40x']) {
        rows.late.push(await cell(st, `a tap on ${on}, ${how}`, async (r, c) => {
          const xy = on === 'X' ? c.xX : on === SHADE ? c.xS : c.xL;
          if (!xy && on === SHADE) throw new Error('no point of the shade outside the layer');
          if (!xy) throw new NA('no link in a channel message on screen');
          // The link's address as the press begins: the page's own, never
          // one an earlier cell wrote (the cell after a changed link
          // reloads the page).
          r.hrefBefore = await js(`document.elementFromPoint(${xy[0]}, ${xy[1]})?.closest('a')?.href || ''`);
          if (on === SHADE) r.onShade = await js(`document.elementFromPoint(${xy[0]}, ${xy[1]}) === slk.top()?.el?.()?.parentElement`);
          if (how.startsWith('busy')) await js(`window.__slowOnce = ${+how.split(' ')[1]}`);
          else await page.cdp('Emulation.setCPUThrottlingRate', { rate: 40 });
          if (on === 'a link changed under the press') {
            dirty = true;
            if (!r.hrefBefore || r.hrefBefore === CHANGED) throw new Error(`the link's address before the press is ${r.hrefBefore || 'none'}`);
            // The address changes while the finger is down, after the page
            // heard the pointerdown: the press is refused at its click
            // ("The page moved").
            await T('touchStart', [xy]);
            try {
              for (let i = 0; i < 40 && !(await js("(window.__ev || []).some((e) => e[0] === 'pointerdown')")); i++) await sleep(5);
              await js(`(document.elementFromPoint(${xy[0]}, ${xy[1]}).closest('a').href = ${JSON.stringify(CHANGED)}, 0)`);
              await sleep(40);
            } finally {
              await T('touchEnd', []);
            }
          } else await tap(xy);
          await sleep(how === 'CPU 40x' ? 1500 : 500);
        }, undefined, { needMsgs: on !== SHADE }));
      }
    }
  }
}
// 2. A key right after the touchend.
if (want.has('key')) {
  for (const st of settings) {
    rows.key.push(await cell(st, 'control: j alone', async () => { await Promise.all(key('j')); }));
    rows.key.push(await cell(st, 'control: a tap on X alone, its touchend busy 400', async (r, c) => {
      await js('window.__slowOnce = 400');
      await T('touchStart', [c.xX]);
      await sleep(40);
      await T('touchEnd', []);
      await sleep(600);
    }));
    for (const how of ['at once after the touchend', 'during the slow touchend (busy 150), after its pointerup', 'during the slow touchend (busy 400), after its pointerup', 'sent 200 ms into the slow touchend (busy 400)']) {
      rows.key.push(await cell(st, `a tap on X, j ${how}`, async (r, c) => {
        const busy = how.match(/busy (\d+)/)?.[1];
        if (busy) await js(`window.__slowOnce = ${busy}`);
        await T('touchStart', [c.xX]);
        await sleep(40);
        if (busy) {
          const end = T('touchEnd', []);
          // The pointerup and the busy touchend under way, then the key.
          // 200 ms into the busy time is the checker's order (run 228):
          // timed from the touchend sent, as a script the page runs waits
          // for the busy time to end, and the click with it.
          if (how.startsWith('sent 200')) await sleep(200);
          else for (let i = 0; i < 40 && !(await js("(window.__ev || []).some((e) => e[0] === 'pointerup')")); i++) await sleep(5);
          await Promise.all(key('j'));
          await end;
        } else {
          await T('touchEnd', []);
          await Promise.all(key('j'));
        }
        await sleep(600);
      }));
    }
  }
}
// 4. slk changes something between the press's backstop and its late
// click: the late click does what the click at once does when the same
// change lands just before it (while the finger is down). Under no
// layer, a layer a press outside closes (More) and one it closes and acts
// under (delete), a tap that acts (on a channel message) and one on a
// link.
const until = async (fn, ms = 2000) => {
  for (const t = Date.now(); Date.now() - t < ms; await sleep(25)) if (await fn()) return true;
  return false;
};
const VIEWS = ['view-apphome', 'view-drafts', 'view-activity', 'view-threads'];
const CHANGES = {
  'slk moves the channel': () => {
    state.conv = 'C2';
    s.push('channel-head', 'channel', 'channel-box', ...VIEWS, { by: '' });
  },
  'slk closes the thread': () => {
    state.thread = false;
    s.push('head', 'thread', 'box', { by: '' });
  },
  'slk removes the tapped message': (r) => {
    state.drop.add(r.tapMsg);
    s.push('channel', { by: '' });
  },
  'slk removes a thread message': (r) => {
    state.drop.add(r.otherMsg);
    s.push('thread', { by: '' });
  },
  'slk answers his star': (r) => {
    state.outcomes = state.outcomes.map(([x, st, ...rest]) => (x === r.starId ? [x, 'done'] : [x, st, ...rest]));
    s.push('outcomes', { by: r.starId });
  },
  'no change': null,
};
// The changes that move his place: after one the late click holds with
// its cause and sends nothing. After any other it does what the late
// click does with no change.
const MOVES = new Set(['slk moves the channel', 'slk closes the thread']);
// The tapped message gone is the press's aim changed under it (the aim
// rule, its own commit): here the late click must send nothing and open
// nothing; what it shows is listed.
const GONE = 'slk removes the tapped message';
const SLK_LAYERS = ['no layer', 'more', 'delete'];
if (want.has('slk')) {
  for (const st of settings.filter((x) => SLK_LAYERS.includes(x.name))) {
    for (const on of ['X', 'a link']) {
      for (const change of Object.keys(CHANGES)) {
        // His star (a request slk leaves pending), before the layer opens.
        const pre = change === 'slk answers his star' ? async (r) => {
          const n0 = s.posts.length;
          await page.click('#col-chan .cmd-star');
          if (!(await until(() => s.posts.slice(n0).some((x) => x.type === 'star')))) throw new Error('his star was not sent');
          r.starId = s.posts.slice(n0).find((x) => x.type === 'star').id;
          await caughtUp();
          for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
        } : undefined;
        for (const when of change === 'no change' ? ['late'] : ['at once', 'late']) {
          const r0 = await cell(st, `a tap on ${on}, ${change}, its click ${when}`, async (r, c) => {
            r.change = change;
            r.when = when;
            const xy = on === 'X' ? c.xX : c.xL;
            if (!xy) throw new NA('no link in a channel message on screen');
            r.tapMsg = await js(`document.elementFromPoint(${xy[0]}, ${xy[1]})?.closest('article.msg')?.id || ''`);
            r.otherMsg = c.far;
            if (change === 'slk removes a thread message' && !c.far) throw new Error('no thread message to remove');
            // The press's backstop, run by the last touchend listener, then
            // slk's change: the click comes after both.
            const atTouchend = (andChange) => js(`(addEventListener('touchend', () => { window.__backstopNow?.(); ${andChange ? 'window.__releaseCommits();' : ''} }, { once: true }), 0)`);
            if (change === 'no change') {
              await atTouchend(false);
              await tap(xy);
              await sleep(800);
              return;
            }
            await js('(window.__holdCommits = true, window.__held = [], 0)');
            const v0 = s.version;
            CHANGES[change](r);
            if (!(await until(() => js('window.__held.length > 0')))) throw new Error("slk's commit did not reach the page");
            const body = await (await fetch(new URL(`commits?since=${v0}`, await js('location.href')))).text();
            await js(`(window.__commitsBody = ${JSON.stringify(body)}, window.__changeVersion = ${s.version}, window.__appliedAtClick = null, 0)`);
            if (when === 'late') {
              await atTouchend(true);
              await tap(xy);
              await sleep(800);
            } else {
              await T('touchStart', [xy]);
              await js('(window.__releaseCommits(), 0)');
              await sleep(60);
              await T('touchEnd', []);
              await sleep(500);
            }
            r.appliedAtClick = await js('window.__appliedAtClick');
          }, pre);
          rows.slk.push(r0);
        }
      }
    }
  }
}

// 4c. A change after the tap's pointerup and before its click, with the
// press still on (its backstop not run), that brings another message's
// text under the finger: the click comes where the finger lifted, and must
// not act there: slk removes the tapped message (its data), and the
// channel, kept at its bottom, brings the message above down into its
// place. Under no layer and the delete question, where such a tap acts
// (under More it only closes the menu).
// textPoint finds a point of a channel message's text (not selected, not
// the layer's) where, with that message gone, the text of the one above
// it comes, with no control within 12 px of the point then or now (Chrome
// moves a tap that near onto a control: its touch adjustment; a single
// line of text leaves no more room): [id, x, y], or null.
const textPoint = () => js(`(() => {
  const top = slk.top?.()?.el?.();
  const clear = (x, y, inside) => [-12, 0, 12].every((dx) => [-12, 0, 12].every((dy) => { const e = document.elementFromPoint(x + dx, y + dy); return !e || (inside(e) && !slk.acting(e)); }));
  for (const m of document.querySelectorAll('#col-chan .stream-in article.msg:not(.sel)')) {
    const next = m.nextElementSibling;
    const near = m.previousElementSibling;
    if ((top && (top.contains(m) || m.contains(top))) || !next || !near?.matches('article.msg')) continue;
    const by = m.getBoundingClientRect().top - next.getBoundingClientRect().top;
    const r = m.querySelector('.body > p')?.getBoundingClientRect();
    if (!r || r.top < 80 || r.bottom > innerHeight - 80) continue;
    for (let y = Math.ceil(r.top) + 2; y < r.bottom - 2; y += 2) {
      for (let x = Math.round(r.left) + 30; x < Math.min(r.right - 30, r.left + 300); x += 10) {
        if (clear(x, y, (e) => m.contains(e)) && clear(x, y + by, (e) => near.contains(e) && !!e.closest('.body'))) return [m.id, x, y];
      }
    }
  }
  return null;
})()`);
if (want.has('slk')) {
  for (const st of settings.filter((x) => ['no layer', 'delete'].includes(x.name))) {
    rows.after.push(await cell(st, `a tap on X, ${GONE} after its pointerup, its click at once`, async (r) => {
      const found = await textPoint();
      if (!found) throw new NA("no point of a channel message's text where the text of the message above it comes, clear of controls");
      const xy = found.slice(1);
      r.X = r.tapMsg = found[0];
      await stillAt(xy);
      await js('(window.__holdCommits = true, window.__held = [], 0)');
      const v0 = s.version;
      CHANGES[GONE](r);
      if (!(await until(() => js('window.__held.length > 0')))) throw new Error("slk's commit did not reach the page");
      const body = await (await fetch(new URL(`commits?since=${v0}`, await js('location.href')))).text();
      await js(`(window.__commitsBody = ${JSON.stringify(body)}, window.__changeVersion = ${s.version}, window.__appliedAtClick = null, 0)`);
      await js("(addEventListener('touchend', () => window.__releaseCommits(), { once: true }), 0)");
      await tap(xy);
      await sleep(800);
      r.appliedAtClick = await js('window.__appliedAtClick');
      r.ctl = await js('[window.__aimDownCtl, window.__aimClickCtl]');
    }));
  }
}

// 4d. A passing note going on its own timer, no data of slk's, between a
// tap's pointerup and its click, the press still on: X is selected and
// carries "Copied the text" (his y; more.js takes it off 2.5 s later), he
// taps the text of a message below it, and the note's timer runs in the
// tap's touchend. X stays where it is (his selection), what is below it
// moves up by the note's height, and the click comes on the text of
// another message: it must select nothing and say "The page moved.".
// notePoint finds a point of the text of a channel message below X, with
// no control within 12 px of it across, where another message lies `by`
// px below (its text or its header beside the name, no control within
// 12 px across): what comes under the point once the note goes:
// [id, x, y], or null.
const notePoint = (x, by) => js(`(() => {
  const clear = (px, py, inside) => [-12, 0, 12].every((dx) => { const e = document.elementFromPoint(px + dx, py); return !!e && inside(e) && !slk.acting(e); });
  const X = document.querySelector(${JSON.stringify(`#col-chan [id="${x}"]`)});
  for (let m = X?.nextElementSibling; m; m = m.nextElementSibling) {
    if (!m.matches('article.msg')) continue;
    const r = m.querySelector('.body > p')?.getBoundingClientRect();
    if (!r || r.top < 80 || r.bottom > innerHeight - 80) continue;
    for (let y = Math.ceil(r.top) + 2; y < r.bottom - 2; y += 2) {
      for (let px = Math.round(r.left) + 30; px < r.right - 30; px += 10) {
        if (!clear(px, y, (e) => m.contains(e))) continue;
        const o = document.elementFromPoint(px, y + ${by})?.closest('article.msg');
        if (o && o !== m && clear(px, y + ${by}, (e) => o.contains(e))) return [m.id, px, y];
      }
    }
  }
  return null;
})()`);
if (want.has('slk')) {
  for (const st of settings.filter((x) => x.name === 'no layer')) {
    rows.note.push(await cell(st, 'his selection carries "Copied the text", he taps a message below it, and the note goes on its timer after the pointerup, its click at once', async (r, c) => {
      r.X = c.X;
      await sel(r.X);
      await sleep(500);
      const hOf = () => js(`document.querySelector(${JSON.stringify(`#col-chan [id="${r.X}"]`)}).getBoundingClientRect().height`);
      const noteOf = () => js(`document.querySelector(${JSON.stringify(`#col-chan [id="${r.X}"]`)})?.querySelector(':scope > .main > .note')?.textContent || ''`);
      const h0 = await hOf();
      // The page's timers of the note's time are held from here, its others
      // run; slk takes the copy at once, as it does.
      await js('(() => { window.__noteHeld = []; window.__st1 = window.setTimeout; window.setTimeout = function (fn, ms, ...a) { if (ms === 2500 && typeof fn === "function") { window.__noteHeld.push(fn); return 0; } return window.__st1.call(window, fn, ms, ...a); }; return 0; })()');
      state.answer = (b) => {
        if (b.type !== 'copy') return false;
        state.outcomes.push([b.id, 'done']);
        s.push('outcomes');
        return true;
      };
      try {
        await page.key('y');
        if (!(await until(async () => /^Copied the text/.test(await noteOf()) && (await js('window.__noteHeld.length')) === 1, 4000))) throw new Error(`wrong start: the note under X is "${await noteOf()}", ${await js('window.__noteHeld.length')} timers held`);
      } finally {
        state.answer = null;
        await js('(window.setTimeout = window.__st1, 0)');
      }
      await sleep(300);
      r.noteH = Math.round((await hOf()) - h0);
      if (r.noteH < 10) throw new Error(`wrong start: the note made X ${r.noteH} px taller`);
      const found = await notePoint(r.X, r.noteH);
      if (!found) throw new NA(`no point of a message's text below X where another message lies ${r.noteH} px below, clear of controls`);
      const xy = found.slice(1);
      r.tapMsg = found[0];
      await stillAt(xy);
      await js("(addEventListener('touchend', () => { window.__noteHeld.shift()(); window.__ev.push(['note-gone', '', '', Math.round(performance.now()), '']); }, { once: true }), 0)");
      await tap(xy);
      await sleep(800);
      r.ctl = await js('[window.__aimDownCtl, window.__aimClickCtl]');
      r.noteAfter = await noteOf();
    }));
  }
}

// 4b. A hover between the backstop and the late click: the touch's own
// mouse events (its mouseover and mousemove) do not stop the press's act
// from taking its click again; his real mouse moving does, and the click
// is an act of its own. Whether the act took it again is read after the
// gate (the act at the click against the act at the pointerdown).
const reopenSpy = `(window.__reSpy || (window.__reSpy = 1,
  ownAdd.call(window, 'pointerdown', (e) => { if (e.isTrusted) window.__pressAct = act; }, true),
  ownAdd.call(window, 'click', (e) => { if (e.isTrusted && e.pointerType === 'touch') window.__reopened = !!act && act === window.__pressAct; }, true)), window.__reopened = null, 0)`;
if (want.has('slk')) {
  for (const st of settings.filter((x) => x.name === 'no layer')) {
    for (const mouseToo of [false, true]) {
      const r0 = await cell(st, `a tap on X, its click late, ${mouseToo ? 'his real mouse moving between the pointerdown and the click' : "only the touch's own mouse events between"}`, async (r, c) => {
        r.hover = mouseToo;
        await js(reopenSpy);
        // The press's backstop, run by the last touchend listener: the
        // click comes after it.
        await js("(addEventListener('touchend', () => window.__backstopNow?.(), { once: true }), 0)");
        await T('touchStart', [c.xX]);
        await sleep(40);
        // His mouse moves while the finger is down.
        if (mouseToo) {
          for (const [x, y] of [[c.xX[0] + 200, c.xX[1] + 30], [c.xX[0] + 220, c.xX[1] + 40]]) await M('mouseMoved', [x, y]);
          await sleep(30);
        }
        await T('touchEnd', []);
        await sleep(800);
        r.reopened = await js('window.__reopened');
      });
      rows.hover.push(r0);
    }
  }
}

// 3. A second touch inside the 100 ms.
// Two fingers down at once: the second is another pointer during the
// first's press, swallowed with "Finish the click first." (page.js,
// otherPointers), so that touchStart is refused at its start by design.
const TWO_FINGERS = 'a second finger during a press is swallowed ("Finish the click first.")';
if (want.has('second')) {
  const firsts = {
    'a tap on X': async (c) => { await T('touchStart', [c.xX]); await sleep(40); },
    'two fingers on X and a thread message': async (c) => { if (!c.xZ) throw new NA('no thread message'); page.refusedPress(TWO_FINGERS); await T('touchStart', [c.xX, c.xZ]); await sleep(40); },
    'a slow-page tap on X (busy 150)': async (c) => { await js('window.__slowOnce = 150'); await T('touchStart', [c.xX]); await sleep(40); },
  };
  for (const st of settings) {
    for (const [fn, first] of Object.entries(firsts)) {
      for (const gap of [30, 150]) {
        rows.second.push(await cell(st, `${fn}, then a tap on Y ${gap} ms after`, async (r, c) => {
          await stillAt(c.xX, c.xY, c.xZ);
          await first(c);
          if (gap) {
            await T('touchEnd', []);
            await sleep(Math.max(0, gap - 15));
            r.yMoved = JSON.stringify(c.xY);
            c.xY = (await msgXY(c.Y)) || c.xY;
            r.yMoved = r.yMoved !== JSON.stringify(c.xY);
            await T('touchStart', [c.xY]);
          } else await Promise.all([T('touchEnd', []), T('touchStart', [c.xY])]);
          await sleep(40);
          await T('touchEnd', []);
          await sleep(400);
        }));
      }
    }
    rows.second.push(await cell(st, 'two fingers on X and a thread message, then a mouse press on Y 30 ms after', async (r, c) => {
      if (!c.xZ) throw new NA('no thread message');
      await stillAt(c.xX, c.xY, c.xZ);
      page.refusedPress(TWO_FINGERS);
      await T('touchStart', [c.xX, c.xZ]);
      await sleep(40);
      await T('touchEnd', []);
      await sleep(30);
      c.xY = (await msgXY(c.Y)) || c.xY;
      await M('mouseMoved', c.xY);
      await M('mousePressed', c.xY);
      await M('mouseReleased', c.xY);
      await sleep(400);
    }));
  }
}
await page.cdp('Emulation.setCPUThrottlingRate', { rate: 1 });
const all = [...rows.late, ...rows.key, ...rows.second, ...rows.slk, ...rows.after, ...rows.note, ...rows.hover];
const finish = (r) => (r.toasts || []).some((t) => t.includes('Finish the click first'));
// The second gesture's pointerdown: the last pointerdown whose pointerId the first gesture did not use.
const secondDown = (r) => { const downs = (r.events || []).filter((e) => e[0] === 'pointerdown'); const firstIds = r.case.startsWith('two fingers') ? downs.slice(0, 2).map((e) => e[2]) : downs.slice(0, 1).map((e) => e[2]); return downs.find((e) => !firstIds.includes(e[2])); };
const finishOnY = (r) => { const d = secondDown(r); return !!d && (r.toastsAt || []).some(([t, x]) => t >= d[3] && x.includes('Finish the click first')); };
if (rows.late.length) {
  check('(listed for reading) a tap whose click comes late: each cell', true, rows.late.map((r) => [r.layer, r.case, short(r)]));
  const diff = [];
  for (const st of settings) {
    for (const on of targetsOf(st)) {
      const mine = rows.late.filter((x) => x.layer === st.name && x.case.startsWith(`a tap on ${on},`) && outcome(x));
      const base = mine.find((r) => r.case.endsWith('busy 0'));
      if (!base) continue;
      for (const r of mine.filter((x) => x !== base)) if (outcome(r) !== outcome(base)) diff.push([st.name, r.case, `click ${r.clickAfterUp} ms after up`, 'got', outcome(r), 'with the click at once', outcome(base)]);
    }
  }
  // A tap on a link with no layer open opens it: the cells under a layer
  // that swallows its click compare against an act that shows.
  const linkGround = rows.late.find((r) => r.layer === 'no layer' && r.case === 'a tap on a link, busy 0');
  if (linkGround) check('(control) with no layer open a tap on a link opens it', !!outcome(linkGround) && (linkGround.tabs > 0 || linkGround.sent.length > 0), short(linkGround));
  check('a tap whose click comes late does what the same tap does when its click comes at once', !diff.length, diff);
  // What the tap does at once, by layer and target: the kinds of outcome
  // the comparison above covers.
  const kindOf = (r) => {
    const closed = r.before.open.length > r.after.open.length;
    const did = r.sent.length || r.tabs || r.after.chan !== r.before.chan;
    if (r.after.held) return 'holds';
    if ((r.toasts || []).some((t) => /The page moved/.test(t))) return 'refused';
    return closed ? (did ? 'closes and acts' : 'closes only') : did ? 'acts' : 'swallowed';
  };
  const kinds = {};
  for (const r of rows.late.filter((x) => x.case.endsWith('busy 0') && outcome(x))) (kinds[kindOf(r)] ||= []).push(`${r.layer}: ${r.case.replace(/, busy 0$/, '')}`);
  check(`(listed for reading) what the tap does with its click at once: ${Object.entries(kinds).map(([k, v]) => `${k} ${v.length}`).join(', ')}`, true, kinds);
  // Every kind of outcome among the taps compared, over the whole run: a
  // run of all layers checks it here; a shard (TW_LAYERS) writes its kinds
  // to TW_SHARDS_DIR, and press-late-click-merge.mjs checks them there.
  const KINDS = ['acts', 'closes only', 'closes and acts', 'refused', 'swallowed'];
  if (!onlyLayers) check(`every kind of outcome is among the taps compared: ${KINDS.join(', ')}`, KINDS.every((k) => kinds[k]?.length), Object.keys(kinds));
  else if (!process.env.TW_SHARDS_DIR) check('a shard (TW_LAYERS) writes what its taps did to TW_SHARDS_DIR, for press-late-click-merge.mjs', false, onlyLayers);
  else fs.writeFileSync(path.join(process.env.TW_SHARDS_DIR, `${onlyLayers.join('+').replace(/[^a-z+-]/g, '_')}.json`), JSON.stringify({ layers: settings.map((x) => x.name), kinds }));
  const shade = rows.late.filter((r) => r.case.includes(SHADE) && outcome(r));
  check(`every tap on the shade outside the layer was on the shade (${shade.length} cells)`, shade.every((r) => r.onShade), shade.filter((r) => !r.onShade).map((r) => [r.layer, r.case]));
  const more = rows.late.filter((r) => outsidePress[r.layer] === 'closes it' && outcome(r));
  const moreBad = (r) => r.sent.length || r.tabs || r.after.chan !== r.before.chan || r.after.open.includes(r.layer) || r.after.held;
  check(`under each layer whose row is "closes it" (${[...new Set(more.map((r) => r.layer))].join(', ')}) a tap outside closes it and does nothing else, whenever its click comes: no request, no tab, the selection stays, no hold`, !more.some(moreBad), more.filter(moreBad).map((r) => [r.case, short(r), r.cause]));
}
if (rows.key.length) {
  check('(listed for reading) a key right after the touchend: each cell, with the order of the key and the click', true, rows.key.map((r) => [r.layer, r.case, (r.events || []).filter((e) => ['pointerup', 'touchend', 'busy-end', 'keydown', 'click'].includes(e[0])).map((e) => e[0]).join(' '), short(r)]));
  const ctl = Object.fromEntries(rows.key.filter((r) => r.case === 'control: j alone').map((r) => [r.layer, r]));
  const tapAlone = Object.fromEntries(rows.key.filter((r) => r.case.startsWith('control: a tap')).map((r) => [r.layer, r]));
  // The key's place among the tap's events: after its pointerup and before
  // its click, the press is still on (rule b1a4e199: until its click or its
  // backstop).
  const at = (r, ty) => (r.events || []).findIndex((e) => e[0] === ty);
  const inPress = (r) => at(r, 'keydown') > at(r, 'pointerup') && at(r, 'pointerup') >= 0 && (at(r, 'click') < 0 || at(r, 'keydown') < at(r, 'click'));
  const taps = rows.key.filter((r) => !r.case.startsWith('control') && outcome(r));
  const over = taps.filter((r) => r.layer !== 'no layer' && inPress(r));
  // Its outcome with the toast left out: the dropped key leaves the tap's.
  const landed = (r) => r && JSON.stringify(JSON.parse(outcome(r)).slice(0, 5));
  const overBad = (r) => !finish(r) || landed(r) !== landed(tapAlone[r.layer]) || /slk/.test(r.cause || '');
  check(`under a layer, a key after the tap's pointerup and before its click (${over.length} cells, every layer kind) is dropped with "Finish the click first.", and the tap lands as the same tap with no key: the same selection, layers, hold, requests and tabs; no cause names slk`, over.length > 0 && !over.some(overBad), over.filter(overBad).map((r) => [r.layer, r.case, short(r), 'tap alone: ' + short(tapAlone[r.layer] || {})]));
  const layersIn = new Set(over.map((r) => r.layer));
  // A layer that covers X has no tap on it (listed as not run).
  const covered = new Set(rows.key.filter((r) => r.na).map((r) => r.layer));
  const missing = settings.map((x) => x.name).filter((n) => n !== 'no layer' && !layersIn.has(n) && !covered.has(n));
  check(`every layer kind whose X is not covered has a cell whose key came after the pointerup and before the click (${layersIn.size} kinds; covered: ${[...covered].join(', ')})`, !missing.length, missing);
  const rest = taps.filter((r) => !over.includes(r));
  const bad = rest.filter((r) => finish(r) || (r.after.held && !ctl[r.layer]?.after?.held));
  check('any other key right after the touchend (under no layer, or after the click) acts as any key does: no "Finish the click first.", and no hold that the same key alone does not make', !bad.length, bad.map((r) => [r.layer, r.case, short(r)]));
}
if (rows.second.length) {
  check('(listed for reading) a second touch: each cell, with every pointer event and its pointerId', true, rows.second.map((r) => [r.layer, r.case, (r.events || []).filter((e) => ['pointerdown', 'pointerup', 'pointercancel', 'busy-end', 'click', 'mousedown'].includes(e[0])).map((e) => `${e[0]}:${e[1]}${e[2]}@${e[3]}`).join(' '), short(r)]));
  // Under the form a press outside keeps the cursor in it and selects
  // nothing (outsidePress): there the tap on Y only must not be refused.
  const okY = (r) => (outsidePress[r.layer] === 'keeps the cursor' || r.after.chan === r.Y) && !finishOnY(r) && !r.after.held;
  const afterTap = rows.second.filter((r) => outcome(r) && r.case.startsWith('a tap on X') && !r.case.includes(' 0 ms'));
  check('a tap on Y 30 ms or more after a tap on X whose click came acts: Y selected, no "Finish the click first." for it, no hold', afterTap.every(okY), afterTap.filter((r) => !okY(r)).map((r) => [r.layer, r.case, short(r)]));
  const afterTwo = rows.second.filter((r) => outcome(r) && r.case.startsWith('two fingers'));
  check('a tap or a press on Y after two fingers (no click) acts at any gap: Y selected, no "Finish the click first." for it, no hold', afterTwo.every(okY), afterTwo.filter((r) => !okY(r)).map((r) => [r.layer, r.case, short(r)]));
  const afterSlow = rows.second.filter((r) => outcome(r) && r.case.startsWith('a slow-page tap') && !r.case.includes(' 0 ms'));
  check('a tap on Y 30 ms or more after a slow-page tap on X (its click 150 ms late) acts: Y selected, no "Finish the click first." for it, no hold', afterSlow.every(okY), afterSlow.filter((r) => !okY(r)).map((r) => [r.layer, r.case, short(r), r.cause]));
  const zero = rows.second.filter((r) => outcome(r) && r.case.includes(' 0 ms'));
  check('(listed for reading) a tap on Y in the same breath as the first touchend (its pointerdown before the first click)', true, zero.map((r) => [r.layer, r.case, short(r), r.cause]));
  const swallowed = rows.second.filter((r) => outcome(r) && !okY(r));
  check('(listed for reading) every cell whose tap or press on Y did not act, or said "Finish the click first."', true, swallowed.map((r) => [r.layer, r.case, short(r)]));
}
if (rows.slk.length) {
  // Each cell's moment, as meant: late, the backstop, then slk's change,
  // then the click, which comes with the change applied; at once, slk's
  // change between the pointerdown and the pointerup.
  const at = (r, ty) => (r.events || []).findIndex((e) => e[0] === ty);
  const momentOk = (r) => (r.change === 'no change' ? at(r, 'backstop') >= 0 && at(r, 'backstop') < at(r, 'click') : r.appliedAtClick === true && (r.when === 'late'
    ? at(r, 'backstop') >= 0 && at(r, 'backstop') < at(r, 'slk-change') && at(r, 'slk-change') < at(r, 'click')
    : at(r, 'pointerdown') < at(r, 'slk-change') && at(r, 'slk-change') < at(r, 'pointerup') && at(r, 'pointerup') < at(r, 'click')));
  const ranSlk = rows.slk.filter((r) => outcome(r));
  check(`(listed for reading) slk's change and the tap's click: each cell (${ranSlk.length} ran)`, true, ranSlk.map((r) => [r.layer, r.case, (r.events || []).filter((e) => ['pointerdown', 'pointerup', 'backstop', 'slk-change', 'click'].includes(e[0])).map((e) => e[0]).join(' '), short(r), r.cause]));
  const offMoment = ranSlk.filter((r) => !momentOk(r));
  check("every cell of slk's change came at its moment: late, after the press's backstop and before the click, at once, while the finger was down; and applied before the click", !offMoment.length, offMoment.map((r) => [r.layer, r.case, (r.events || []).map((e) => e[0]).join(' '), r.appliedAtClick]));
  const late = ranSlk.filter((r) => r.when === 'late' && r.change !== 'no change');
  const moved = late.filter((r) => MOVES.has(r.change));
  const movedBad = moved.filter((r) => !r.after.held || !r.cause || refusals(r) || r.sent.length || r.tabs);
  check(`after slk's change that moved his place (the channel moved, the thread closed) between the backstop and the late click, the click holds with its cause and nothing else (no toast), and sends nothing, opens nothing (${moved.length} cells: ${[...new Set(moved.map((r) => r.cause))].join(', ')})`, !movedBad.length && moved.length, movedBad.map((r) => [r.layer, r.case, short(r), r.cause]));
  const gone = late.filter((r) => r.change === GONE);
  // Whether it selects what came under the finger is the same with the
  // click at once: a commit while the finger is down, its own commit.
  const goneBad = gone.filter((r) => r.sent.length || r.tabs || !oneResult(r));
  check(`after slk removed the tapped message between the backstop and the late click, the click sends nothing and opens nothing, and ends in one result: held, or told once (${gone.length} cells)`, !goneBad.length && gone.length, goneBad.map((r) => [r.layer, r.case, short(r), r.cause]));
  check('(listed for reading) what the late click shows when slk removed the tapped message', true, gone.map((r) => [r.layer, r.case, short(r), r.cause]));
  const base = (r) => ranSlk.find((x) => x.layer === r.layer && x.change === 'no change' && x.case.startsWith(r.case.split(',')[0] + ','));
  const others = late.filter((r) => !MOVES.has(r.change) && r.change !== GONE);
  const shifted = ranSlk.filter((r) => r.when === 'late' && (r.change === 'slk removes a thread message' || r.change === 'slk answers his star' || r.change === 'no change') && (!r.aim || r.aim[0] !== r.aim[1]));
  check("slk's change that does not move his place leaves the press's point on the same message and link at the click", !shifted.length, shifted.map((r) => [r.layer, r.case, 'at the pointerdown', r.aim?.[0], 'at the click', r.aim?.[1]]));
  const othersBad = others.filter((r) => !base(r) || outcome(r) !== outcome(base(r)) || r.cause !== base(r).cause);
  check(`after slk's change that did not move his place (the answer to his star, a thread message removed), the late click does what the late click does with no change (${others.length} cells)`, !othersBad.length && others.length, othersBad.map((r) => [r.layer, r.case, short(r), r.cause, 'with no change', base(r) ? short(base(r)) : 'no cell']));
  // For reading at this head only: the same change while the finger is
  // down and the click at once (a fault of its own, the next commit).
  const pairs = [];
  for (const r of late) {
    const b = ranSlk.find((x) => x.layer === r.layer && x.when === 'at once' && x.case === r.case.replace(/its click late$/, 'its click at once'));
    if (b) pairs.push([r, b]);
  }
  const unlike = pairs.filter(([r, b]) => outcome(r) !== outcome(b) || r.cause !== b.cause);
  check(`(listed for reading) the late click against the same change while the finger is down and the click at once: ${unlike.length} of ${pairs.length} pairs differ`, true, unlike.map(([r, b]) => [r.layer, r.case, 'late', short(r), r.cause, 'at once', short(b), b.cause]));
}
if (rows.hover.length) {
  const at = (r, ty) => (r.events || []).findIndex((e) => e[0] === ty);
  const ok = (r) => at(r, 'backstop') >= 0 && at(r, 'backstop') < at(r, 'click') && (!r.hover || (at(r, 'mouse-move') > at(r, 'pointerdown') && at(r, 'mouse-move') < at(r, 'click'))) && r.reopened === !r.hover;
  const ran = rows.hover.filter((r) => outcome(r));
  check(`a late click after the backstop is the press's act again with only the touch's own mouse events between, and an act of its own when his real mouse moved after the pointerdown (${ran.length} cells)`, ran.length === rows.hover.length && ran.every(ok), rows.hover.map((r) => [r.case, (r.events || []).map((e) => e[0]).filter((x) => ['pointerdown', 'pointerup', 'backstop', 'mouse-move', 'click'].includes(x)).join(' '), 'reopened', r.reopened, r.error || r.na || '']));
}
if (rows.after.length) {
  const at = (r, ty) => (r.events || []).findIndex((e) => e[0] === ty);
  const ran = rows.after.filter((r) => outcome(r));
  const msgOf = (aim) => String(aim || '').split(' ')[0];
  // Its start: the change after the pointerup and before the click (slk's
  // applied at the click), the backstop not run before the click, the
  // pointerdown on the tapped message's text and the click on another
  // message's, no control at either.
  const changeAt = (r) => at(r, 'slk-change');
  const offStart = ran.filter((r) => !(at(r, 'pointerup') < changeAt(r) && changeAt(r) < at(r, 'click') && (at(r, 'backstop') < 0 || at(r, 'backstop') > at(r, 'click')) && r.appliedAtClick === true && msgOf(r.aim?.[0]) === r.tapMsg && msgOf(r.aim?.[1]) && msgOf(r.aim?.[1]) !== r.tapMsg && r.ctl?.[0] === false && r.ctl?.[1] === false));
  check(`every cell of slk removing the tapped message after the pointerup came at its moment, its pointerdown on the tapped message's text and its click on another message's, no control at either (${ran.length} of ${rows.after.length} ran)`, ran.length === rows.after.length && !offStart.length, offStart.map((r) => [r.layer, r.case, (r.events || []).map((e) => e[0]).join(' '), r.appliedAtClick, r.aim, r.ctl]));
  // It selects nothing, sends nothing, opens nothing, and says so or holds.
  const bad = ran.filter((r) => r.after.chan !== r.before.chan || r.sent.length || r.tabs || !oneResult(r));
  check('a click that comes on another message, slk having removed the tapped one after the pointerup, acts on nothing there: the selection, requests and tabs unchanged, and one result: he is told once ("The page moved. Click again.") with no hold, or held with no toast', !bad.length, bad.map((r) => [r.layer, r.case, short(r), r.cause]));
}
if (rows.note.length) {
  const at = (r, ty) => (r.events || []).findIndex((e) => e[0] === ty);
  const ran = rows.note.filter((r) => outcome(r));
  const msgOf = (aim) => String(aim || '').split(' ')[0];
  // Its start: the note gone between the pointerup and the click, the
  // backstop not run before the click, the pointerdown on the tapped
  // message's text and the click on another message's, no control at
  // either, and no data of slk's after the copy.
  const offStart = ran.filter((r) => !(at(r, 'pointerup') < at(r, 'note-gone') && at(r, 'note-gone') < at(r, 'click') && (at(r, 'backstop') < 0 || at(r, 'backstop') > at(r, 'click')) && !r.noteAfter && msgOf(r.aim?.[0]) === r.tapMsg && msgOf(r.aim?.[1]) && msgOf(r.aim?.[1]) !== r.tapMsg && r.ctl?.[0] === false && r.ctl?.[1] === false));
  check(`every cell of a passing note going after the pointerup came at its moment, its pointerdown on the tapped message's text and its click on another message's, no control at either (${ran.length} of ${rows.note.length} ran)`, ran.length === rows.note.length && !offStart.length, offStart.map((r) => [r.layer, (r.events || []).map((e) => e[0]).join(' '), r.aim, r.ctl, r.noteH, r.noteAfter]));
  const bad = ran.filter((r) => r.after.chan !== r.X || r.sent.some((t) => t !== 'copy') || r.tabs || !(r.toasts || []).some((t) => /The page moved\. Click again\./.test(t)));
  check('a click that comes on another message, a passing note going after the pointerup having moved it under the finger, selects nothing, opens nothing and says "The page moved. Click again."', !bad.length, bad.map((r) => [r.layer, r.case, short(r)]));
}
check(`no cell errors (${all.filter((r) => !r.na && !r.error).length} of ${all.length} ran)`, !all.some((r) => r.error), all.filter((r) => r.error).map((r) => [r.layer, r.case, r.error]));
check('(listed for reading) cells not run, and why', true, all.filter((r) => r.na).map((r) => [r.layer, r.case, r.na]));
// A generated check never skips in silence.
const mayNotRun = [
  { why: 'the layer covers the channel (its shade, or a view in place of the columns): no two of its messages to tap', is: (r) => /no two channel messages on screen|a target is covered/.test(r.na || '') },
  { why: 'no thread message beside the channel for the second finger', is: (r) => /no thread message/.test(r.na || '') },
  { why: 'no link in a channel message outside the layer', is: (r) => /no link in a channel message/.test(r.na || '') },
];
const notRun = all.filter((r) => r.na || r.error);
const unlisted = notRun.filter((r) => !mayNotRun.some((x) => x.is(r)));
check(`every cell ran or is on the list of cells that may not run (${all.length} meant, ${all.length - notRun.length} ran, ${notRun.length} did not run: ${mayNotRun.map((x) => `${notRun.filter((r) => x.is(r)).length} as ${x.why}`).join('; ')})`, !unlisted.length, unlisted.map((r) => [r.layer, r.case, r.na || r.error]));
done();
