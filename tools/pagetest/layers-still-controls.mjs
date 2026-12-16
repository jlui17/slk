// The click guard's rule (page.js, stillUnder): a control that has not
// moved on screen for the still time (clickStill) is never refused,
// whatever happened to the page elsewhere. Each layer kind the walks
// open, in the column its opener uses and, for one a key opens on a
// message, in the other column too, at 1440 and 760 wide: it opens, the
// page settles, he waits until the page says a click on each of its
// controls acts (lib.mjs, untilClickActs), and he presses each control the
// layer draws, the pointer moving onto it first (its message's hover
// changes the page there), then, each time with the layer opened again,
// a link and a reaction in each column's messages outside it. A press is refused at its pointerdown, for
// any button, so each is a right press, which acts on nothing: it must
// never say "The page moved. Click again." for a control whose box is
// where it was when the wait ended. Invented content.
import { check, done, deadlineIn, sleep } from './lib.mjs';
import { reset, caughtUp } from './holdwalk/table.mjs';
import { layers, page, js, state, isOpen, sel, until } from './layers/setup.mjs';

deadlineIn(2_400_000);
state.refuse = () => false;
const moved = 'The page moved. Click again.';
// A key that opens a layer on the selected message, and the channel's
// messages to try it on (the first that opens it).
const onMessage = { delete: 'D', 'load-images': 'I', 'remove-preview': 'x', more: 'M', react: 'r', forward: 'F', 'all-keys': '?', viewer: 'v', 'marks-list': "'", profile: 'K', shortcuts: '.', 'command-line': ':' };
const channelIds = () => js("[...document.querySelectorAll('#col-chan .stream-in article.msg')].map((m) => m.id).slice(-12)");
const key = (k) => page.key(k);

const closeOtherTabs = async () => {
  const href = await js('location.href');
  for (const t of await page.tabs()) {
    if (t.url === href) continue;
    const port = new URL(t.webSocketDebuggerUrl || 'ws://127.0.0.1:0/').port;
    if (port && port !== '0') await fetch(`http://127.0.0.1:${port}/json/close/${t.id}`).catch(() => {});
  }
  await page.cdp('Page.bringToFront', {}).catch(() => {});
};
async function fresh(w) {
  await page.size(w, 900);
  await closeOtherTabs();
  await page.cdp('Page.reload', {});
  await sleep(1500);
  await reset({ thread: true, w });
  await page.endHold();
  await js('(window.__toasts = [], window.__toastOwn || (window.__toastOwn = slk.toast, slk.toast = (...a) => (window.__toasts.push(String(a[0])), window.__toastOwn(...a))), 0)');
}
// Every control the top layer draws whose middle hits it: its point and
// its box.
const controls = () => js(`(() => { const el = slk.top()?.el?.(); if (!el) return []; const out = []; const seen = new Set(); for (const e of el.querySelectorAll('button, a[href], input, textarea, select, summary, label, [role=menuitem], [role=option], [tabindex]')) { const c = slk.acting(e) || e; if (seen.has(c)) continue; const r = c.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue; const x = Math.round(r.left + Math.min(r.width / 2, 30)), y = Math.round(r.top + r.height / 2); const at = document.elementFromPoint(x, y); if (!at || !(c === at || c.contains(at))) continue; seen.add(c); out.push({ xy: [x, y], box: [r.left, r.top, r.width, r.height].map(Math.round).join(','), name: (c.tagName + ' ' + (c.textContent || c.placeholder || c.getAttribute('aria-label') || '')).trim().slice(0, 40) }); } return out.slice(0, 12); })()`);
// Controls in the messages under a layer, in each column, outside it.
const ground = { 'a link in a channel message': '#col-chan .stream-in article.msg .body a[href]', 'a reaction in the channel': '#col-chan .stream-in article.msg .react, #col-chan .stream-in article.msg .reaction', 'a link in a thread message': '#col-main .stream-in article.msg .body a[href]', 'a reaction in the thread': '#col-main .stream-in article.msg .react, #col-main .stream-in article.msg .reaction' };
const groundAt = (q) => js(`(() => { const top = slk.top()?.el?.(); for (const e of document.querySelectorAll(${JSON.stringify(q)})) { const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue; const x = Math.round(r.left + Math.min(r.width / 2, 20)), y = Math.round(r.top + r.height / 2); const at = document.elementFromPoint(x, y); if (!at || !(e === at || e.contains(at)) || top?.contains(at)) continue; const c = slk.acting(at) || e; const b = c.getBoundingClientRect(); return { xy: [x, y], box: [b.left, b.top, b.width, b.height].map(Math.round).join(',') }; } return null; })()`);
const boxAt = (xy) => js(`(() => { const e = slk.acting(document.elementFromPoint(${xy[0]}, ${xy[1]})) || document.elementFromPoint(${xy[0]}, ${xy[1]}); const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round).join(','); })()`);
const M = (type, xy, o = {}) => page.cdp('Input.dispatchMouseEvent', { type, x: xy[0], y: xy[1], button: o.button || 'none', buttons: o.buttons ?? 0, clickCount: type === 'mouseMoved' ? 0 : 1 });
const rightPress = async (xy) => {
  await M('mouseMoved', xy);
  await M('mousePressed', xy, { button: 'right', buttons: 2 });
  await M('mouseReleased', xy, { button: 'right', buttons: 0 });
  await sleep(120);
};

// Each kind in the column its opener uses, and each one a key opens on
// a message in the channel too.
const cells = [];
for (const l of layers) cells.push({ name: l.name, column: 'its own', open: l.open });
for (const [name, k] of Object.entries(onMessage)) {
  cells.push({
    name, column: 'the channel', open: async () => {
      for (const id of await channelIds()) {
        await sel(id);
        await key(k);
        if (await until(() => isOpen(name), 800).catch(() => false)) return;
        for (let i = 0; i < 3 && (await js('slk.top()')); i++) await key('Escape');
        await page.endHold();
      }
    },
  });
}
const bad = [];
const rows = [];
for (const w of [1440, 760]) {
  for (const c of cells) {
    const r = { width: w, layer: c.name, column: c.column, pressed: 0 };
    rows.push(r);
    if (w === 760 && c.column === 'the channel') { r.na = 'the channel does not show at 760'; continue; }
    try {
      const open = async () => {
        await fresh(w);
        await c.open();
        await caughtUp();
        for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
        await js('slk.seenPaint() || 0');
        if (!((await isOpen(c.name)) && (await js(`slk.top()?.name === ${JSON.stringify(c.name)}`)))) return false;
        const pts = (await controls()).map((ctl) => ctl.xy);
        if (pts.length && (await page.untilClickActs(...pts)).left) throw new Error('a control of the layer never stood still');
        return true;
      };
      if (!(await open())) { r.na = 'did not open, or not on top'; continue; }
      const list = await controls();
      if (!list.length) { r.na = 'draws no control'; continue; }
      for (let i = 0; i < list.length; i++) {
        const ctl = list[i];
        if (!(await isOpen(c.name)) && !(await open())) { r.na = `did not open again before ${ctl.name}`; break; }
        await js('(window.__toasts = [], 0)');
        const before = await boxAt(ctl.xy);
        await rightPress(ctl.xy);
        r.pressed++;
        const toasts = await js('window.__toasts');
        if (toasts.includes(moved)) (r.refused ||= []).push(`${ctl.name} ${before === ctl.box ? 'still' : 'moved'}`);
        // A control that is where it was when the wait ended has not
        // moved for the still time: it is never refused.
        if (toasts.includes(moved) && before === ctl.box) bad.push([w, c.name, c.column, ctl.name, ctl.box]);
        if (await js('slk.holding()')) { r.held = (r.held || 0) + 1; await page.endHold(); }
      }
      // Then a link and a reaction in each column's messages, under the
      // layer: a press outside it, refused or not as the same rule says.
      for (const [gn, q] of Object.entries(ground)) {
        if (!(await open())) { r.na = `did not open again before ${gn}`; break; }
        const g = await groundAt(q);
        if (!g) { (r.noGround ||= []).push(gn); continue; }
        if ((await page.untilClickActs(g.xy)).left) throw new Error(`${gn} never stood still`);
        await js('(window.__toasts = [], 0)');
        const before = await boxAt(g.xy);
        await rightPress(g.xy);
        r.pressed++;
        if ((await js('window.__toasts')).includes(moved)) {
          (r.refused ||= []).push(`${gn} ${before === g.box ? 'still' : 'moved'}`);
          if (before === g.box) bad.push([w, c.name, c.column, gn, g.box]);
        }
        if (await js('slk.holding()')) { r.held = (r.held || 0) + 1; await page.endHold(); }
      }
    } catch (e) {
      r.error = String(e).slice(0, 160);
    }
    console.log('INFO', JSON.stringify(r));
  }
}
const ran = rows.filter((r) => r.pressed);
check(`a control still for the still time is never refused ("The page moved. Click again."), in every layer kind, column and width (${ran.length} layers, ${ran.reduce((n, r) => n + r.pressed, 0)} presses)`, !bad.length && ran.length >= 30, bad);
check('no cell errors', !rows.some((r) => r.error), rows.filter((r) => r.error));
check('(listed for reading) cells not run, and why', true, rows.filter((r) => r.na).map((r) => [r.width, r.layer, r.column, r.na]));
done();
