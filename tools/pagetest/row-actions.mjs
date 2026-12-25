// A pinned row's own buttons (pinned.go, pinned.css, pinned.js): a
// hovered row, and the keyboard's row, shows Snooze (Wake on a snoozed
// row) and Settle (Un-settle on a settled one) beside its "…", as T3
// Code's sidebar does. Each sends what its menu item and its key send
// and opens no thread; each takes no Tab stop and names its move and key.
// The page's still rule (page.js) treats them as it treats the "…": a
// click on one at once after the hover acts, and a click on one slk
// moved under the resting pointer (a reorder, or the row above leaving
// after a settle) is refused for the still time. On a row that needs the
// user, the word on its top line stays readable while hovered, at 1440
// and in the 200 px sidebar. The slk look draws none of it. Run on
// lib.mjs's stub with fixture/pinned (slk's own parts) and headless
// Chrome; every name is invented.
//
//   node tools/pagetest/row-actions.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import path from 'node:path';
import { lookOf, stub, browser, check, done, sleep, esc, fixture, shots } from './lib.mjs';

const base = (n) => {
  const f = path.join(fixture('merged', 'thread'), `${n}.html`);
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
};
const fx = (n) => fs.readFileSync(fixture('pinned', n), 'utf8');
const keysOf = (html) => [...html.matchAll(/<div class="pn-row pn-stop" role="button" data-key="([^"]+)"/g)].map((m) => m[1]);

const day = fx('day.html');
const state = { pinned: day, outcomes: [] };
const parts = {
  ...Object.fromEntries(['head', 'thread', 'box', 'list', 'channel-head', 'channel', 'channel-box'].map((n) => [n, () => base(n)])),
  outcomes: () => '<div>' + state.outcomes.map(([id, st]) => `<i data-id="${esc(id)}" data-state="${st}"></i>`).join('') + '</div>',
  pinned: () => state.pinned,
};
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
    state.outcomes.push([b.id, 'done']);
    s.push('outcomes');
  },
});

const page = await browser({ width: 1440, height: 900 });
await page.open(s.url);
const { js } = page;
const { look } = await lookOf(page);
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
const pageKeys = () => js("[...document.querySelectorAll('#pinned .pn-row')].map((r) => r.dataset.key)");
const show = async (html) => {
  state.pinned = html;
  s.push('pinned');
  const want = JSON.stringify(keysOf(html));
  const ok = await until(async () => JSON.stringify(await pageKeys()) === want);
  await sleep(60);
  return ok;
};
const posted = (from, type) => s.posts.slice(from).filter((p) => !type || p.type === type);
const keyOf = (p) => `${p.channel}/${p.thread}`;
const rowSel = (key) => `#pinned .pn-row[data-key="${key}"]`;
// shot takes the whole window and, beside it, the sidebar alone.
const shot = async (name) => {
  await page.shot(`row-actions-${name}.png`);
  const r = await js("(() => { const b = document.getElementById('pinned').getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; })()");
  if (!r[2]) return;
  const c = await page.cdp('Page.captureScreenshot', { format: 'png', clip: { x: r[0], y: r[1], width: r[2], height: r[3], scale: 2 } });
  fs.writeFileSync(path.join(shots, `row-actions-${name}-sidebar.png`), Buffer.from(c.data, 'base64'));
};
// away rests the pointer over the thread's column, off the sidebar.
const away = async () => {
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1100, y: 450 });
  await sleep(80);
};
const leaveAll = async () => {
  for (let i = 0; i < 2; i++) await page.key('Escape');
  await page.asReader("(slk.pinnedList.leave(), slk.list.leave(), slk.pinned.view('slack'), true)");
  await sleep(80);
};
// buttons is each of a row's own buttons as the page shows it now.
const buttons = (key) => js(`(() => {
  const row = document.querySelector(${JSON.stringify(rowSel(key))});
  if (!row) return null;
  return [...row.querySelectorAll('.pn-act')].map((b) => { const r = b.getBoundingClientRect(); const cs = getComputedStyle(b); return { act: b.dataset.act, label: b.getAttribute('aria-label'), title: b.title, tab: b.getAttribute('tabindex'), shows: cs.opacity === '1' && cs.pointerEvents !== 'none', box: [r.left, r.top, r.right, r.bottom] }; });
})()`);
const centre = (b) => [Math.round((b.box[0] + b.box[2]) / 2), Math.round((b.box[1] + b.box[3]) / 2)];
const hover = async (key) => {
  const r = await js(`(() => { const r = document.querySelector(${JSON.stringify(rowSel(key))})?.getBoundingClientRect(); return r ? [Math.round(r.left + 40), Math.round(r.top + 10)] : null; })()`);
  if (r) await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r[0], y: r[1] });
  await sleep(80);
  await page.eased(); // the row's buttons fade in (motion.css)
  return r;
};
// clickButton clicks row key's button of act as the reader does (he
// looks first: lib.mjs waits for the still rule); false when none.
const clickButton = async (key, act) => {
  const sel = `${rowSel(key)} .pn-act[data-act="${act}"]`;
  if (!(await js(`!!document.querySelector(${JSON.stringify(sel)})`))) return false;
  await hover(key);
  await page.click(sel);
  await sleep(150);
  return true;
};
const toasts = () => js("[...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.textContent).join('|')");
const clearToasts = () => js("(document.querySelectorAll('#keyline .toast').forEach((t) => (t.hidden = true)), 0)");

await until(() => js("!!document.querySelector('#pinned .pn-row')"));
await sleep(300);

if (look !== 't3') {
  const none = await js("[...document.querySelectorAll('.pn-act')].every((b) => !b.getClientRects().length) && getComputedStyle(document.getElementById('pinned')).display === 'none'");
  check('slk: the slk look draws no sidebar and none of its row buttons', none, null);
  check('no script errors', !page.scriptErrors().length, page.scriptErrors());
  done();
}

await show(day);
await away();
const listKeys = await js("[...document.querySelectorAll('#pinned .pn-list .pn-row')].map((r) => r.dataset.key)");
const rankOf = (r) => js(`[...document.querySelectorAll('#pinned .pn-list .pn-row[data-rank="${r}"]')].map((x) => x.dataset.key)`);
const quiet = (await rankOf('quiet'))[0];
const needs = await rankOf('needs');

// ---------- what each row offers ----------
const labels = { snooze: 'Snooze (w)', 'wake-thread': 'Wake (w)', 'settle-thread': 'Settle (e)', 'unsettle-thread': 'Un-settle (e)' };
const offers = await js(`[...document.querySelectorAll('#pinned .pn-row')].map((r) => ({ key: r.dataset.key, menu: [...r.querySelectorAll('.pn-rowmenu .pn-ri')].map((i) => i.dataset.action).filter((a) => a !== 'unpin-thread' && a !== 'group'), acts: [...r.querySelectorAll('.pn-act')].map((b) => ({ act: b.dataset.act, label: b.getAttribute('aria-label'), title: b.title, tab: b.getAttribute('tabindex'), type: b.type })) }))`);
const offerBad = offers.filter((o) => JSON.stringify(o.acts.map((a) => a.act)) !== JSON.stringify(o.menu) || o.acts.some((a) => a.label !== labels[a.act] || a.title !== labels[a.act] || a.tab !== '-1' || a.type !== 'button'));
check('every row has its own buttons: its menu\'s moves but Unpin and the group item (Snooze or Wake, then Settle or Un-settle), each named with its key ("Settle (e)") in its aria-label and title, and none a Tab stop',
  offers.length === keysOf(day).length && offers.every((o) => o.acts.length === 2) && !offerBad.length, offerBad.slice(0, 4));
const atRest = await js("[...document.querySelectorAll('#pinned .pn-act')].filter((b) => { const c = getComputedStyle(b); return c.opacity !== '0' || c.pointerEvents !== 'none'; }).length");
check('with the pointer off the sidebar and the keyboard elsewhere, no row shows its buttons (each still in its place, unseen and not pressable)', (await js("document.querySelectorAll('#pinned .pn-act').length")) > 0 && atRest === 0, atRest);

// ---------- a hovered row ----------
// layout is a row's buttons, its "…" and its words, while it is hovered.
const layout = (key) => js(`(() => {
  const row = document.querySelector(${JSON.stringify(rowSel(key))});
  const rb = row.getBoundingClientRect();
  const shown = [...row.querySelectorAll('.pn-act, .pn-more')].filter((b) => getComputedStyle(b).opacity === '1').map((b) => b.getBoundingClientRect());
  const ttl = row.querySelector('.ttl'), tb = ttl.getBoundingClientRect(), textRight = tb.right - parseFloat(getComputedStyle(ttl).paddingRight);
  const st = row.querySelector('.top .st'), sb = st.getBoundingClientRect();
  const hits = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  return {
    shown: shown.length,
    inside: shown.every((b) => b.left >= rb.left && b.right <= rb.right && b.top >= rb.top && b.bottom <= rb.bottom),
    apart: shown.every((a, i) => shown.every((b, j) => i === j || !hits(a, b))),
    titleClear: shown.every((b) => textRight <= b.left + 0.5),
    titleRoom: Math.round(textRight - tb.left),
    word: st.textContent, wordClear: shown.every((b) => !hits(b, sb)), wordWhole: st.scrollWidth <= st.clientWidth + 1 && sb.right <= rb.right,
  };
})()`);
await hover(quiet);
const hq = await buttons(quiet);
const others = await js(`[...document.querySelectorAll('#pinned .pn-row:not([data-key="${quiet}"]) .pn-act')].filter((b) => getComputedStyle(b).opacity !== '0').length`);
const lq = hq?.length ? await layout(quiet) : null;
check('a hovered row shows its Snooze and Settle beside its "…", inside the row, apart, the title\'s text giving way; no other row shows its buttons',
  hq?.length === 2 && hq.every((b) => b.shows) && others === 0 && lq?.shown === 3 && lq.inside && lq.apart && lq.titleClear, { hq, others, lq });
await shot('hovered-row-1440');

for (const key of needs) {
  await hover(key);
  const l = (await buttons(key))?.length ? await layout(key) : null;
  check(`a hovered row that needs the user (${key}): its word "${l?.word}" stays whole and uncovered while its buttons show`, l?.shown === 3 && l.wordClear && l.wordWhole && l.inside && l.apart && l.titleClear, l);
}
await hover(needs.find((k) => k !== (day.match(/data-open="([^"]*)"/)?.[1])) || needs[0]);
await shot('hovered-needs-row-1440');

// ---------- what a click sends ----------
let from = s.posts.length;
const viewWas = await js('document.getElementById("frame").dataset.view');
const settled = await clickButton(quiet, 'settle-thread');
const sent = posted(from).map((p) => [p.type, keyOf(p)]);
check('a click on a hovered row\'s Settle sends settle-thread for that row\'s thread, and nothing else: no thread opens',
  settled && JSON.stringify(sent) === JSON.stringify([['settle-thread', quiet]]) && (await js('document.getElementById("frame").dataset.view')) === viewWas, { sent, viewWas });

await show(day);
from = s.posts.length;
const snoozeOpened = await clickButton(quiet, 'snooze');
const menu = await js(`(() => { const m = document.querySelector('.pn-menu[data-menu="snooze"]'); const b = document.querySelector(${JSON.stringify(`${rowSel(quiet)} .pn-act[data-act="snooze"]`)}); if (!m || m.hidden || !b) return null; const mr = m.getBoundingClientRect(), br = b.getBoundingClientRect(); return { items: m.querySelectorAll('.pn-si').length, at: (mr.top >= br.bottom - 0.5 || mr.bottom <= br.top + 0.5) && Math.abs(mr.left - br.left) < 1, menu: [mr.left, mr.top, mr.right, mr.bottom], button: [br.left, br.top, br.right, br.bottom], expanded: b.getAttribute('aria-expanded'), shows: getComputedStyle(b).opacity === '1', inside: mr.right <= innerWidth - 8 }; })()`);
const noneYet = posted(from).length;
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1100, y: 450 });
await sleep(80);
const stays = await js(`getComputedStyle(document.querySelector(${JSON.stringify(`${rowSel(quiet)} .pn-act[data-act="snooze"]`)})).opacity === '1'`).catch(() => false);
await page.shot('row-actions-snooze-menu-1440.png');
if (menu) await page.click('.pn-menu[data-menu="snooze"] .pn-si');
await sleep(150);
const snoozedTo = posted(from);
check('a click on a hovered row\'s Snooze opens the snooze menu at it (under it, or over it with no room under), for that row, sending nothing; the button stays shown while its menu is open; an item snoozes that row\'s thread',
  snoozeOpened && menu?.items > 0 && menu.at && menu.inside && menu.expanded === 'true' && stays && noneYet === 0 && snoozedTo.length === 1 && snoozedTo[0].type === 'snooze-thread' && keyOf(snoozedTo[0]) === quiet && !!snoozedTo[0].until, { menu, noneYet, stays, snoozedTo });
await away();

// The shelves: a snoozed row offers Wake, a settled one Un-settle.
await show(day);
await page.click('#pinned .pn-shelf[data-shelf="snoozed"] .pn-shead');
await sleep(120);
const snoozedKey = await js("[...document.querySelectorAll('#pinned .pn-shelf[data-shelf=\"snoozed\"] .pn-row')].find((r) => r.getClientRects().length && r.getAttribute('aria-current') !== 'true')?.dataset.key || ''");
await hover(snoozedKey);
const hs = await buttons(snoozedKey);
await shot('hovered-snoozed-row-1440');
from = s.posts.length;
const woke = await clickButton(snoozedKey, 'wake-thread');
const wakeSent = posted(from).map((p) => [p.type, keyOf(p)]);
check('a snoozed row shows Wake ("Wake (w)") in Snooze\'s place, and a click on it wakes that row\'s thread at once, opening nothing',
  hs?.map((b) => b.label).join('|') === 'Wake (w)|Settle (e)' && hs.every((b) => b.shows) && woke && JSON.stringify(wakeSent) === JSON.stringify([['wake-thread', snoozedKey]]), { hs, wakeSent });
await page.click('#pinned .pn-shelf[data-shelf="settled"] .pn-shead');
await sleep(120);
const settledKey = await js("[...document.querySelectorAll('#pinned .pn-shelf[data-shelf=\"settled\"] .pn-row')].find((r) => r.getClientRects().length)?.dataset.key || ''");
await hover(settledKey);
const hst = await buttons(settledKey);
await shot('hovered-settled-row-1440');
from = s.posts.length;
const unsettled = await clickButton(settledKey, 'unsettle-thread');
const unsettleSent = posted(from).map((p) => [p.type, keyOf(p)]);
check('a settled row shows Un-settle ("Un-settle (e)") in Settle\'s place, and a click on it un-settles that row\'s thread, opening nothing',
  hst?.map((b) => b.label).join('|') === 'Snooze (w)|Un-settle (e)' && hst.every((b) => b.shows) && unsettled && JSON.stringify(unsettleSent) === JSON.stringify([['unsettle-thread', settledKey]]), { hst, unsettleSent });
await page.click('#pinned .pn-shelf[data-shelf="settled"] .pn-shead');
await away();

// ---------- the keyboard's row ----------
await show(day);
await leaveAll();
await away();
await page.asReader(`(slk.pinnedList.enter(${JSON.stringify(quiet)}), true)`);
await sleep(80);
await page.eased();
const kb = await buttons(quiet);
const kbOthers = await js(`[...document.querySelectorAll('#pinned .pn-row:not([data-key="${quiet}"]) .pn-act')].filter((b) => getComputedStyle(b).opacity !== '0').length`);
await shot('keyboard-row-1440');
from = s.posts.length;
await page.key('w');
const wMenu = await js("!document.querySelector('.pn-menu[data-menu=\"snooze\"]')?.hidden");
await page.key('Escape');
await page.key('e');
await sleep(120);
const eSent = posted(from).map((p) => [p.type, keyOf(p)]);
await page.asReader(`(slk.pinnedList.enter(${JSON.stringify(quiet)}), true)`);
from = s.posts.length;
await page.key('f');
await sleep(120);
const fSent = posted(from).map((p) => [p.type, keyOf(p)]);
check('the keyboard\'s row shows its buttons with the pointer away, no other row does, and w, e and f still snooze (its menu), settle and unpin it',
  kb?.length === 2 && kb.every((b) => b.shows) && kbOthers === 0 && wMenu && JSON.stringify(eSent) === JSON.stringify([['settle-thread', quiet]]) && JSON.stringify(fSent) === JSON.stringify([['unpin-thread', quiet]]), { kb, kbOthers, wMenu, eSent, fSent });
await leaveAll();

// ---------- the still rule ----------
// Hover, click at once: the pointer rests off the sidebar, goes onto a
// row's button, and presses in the same breath. waits is what the
// page's still rule says of the point right after the hover (0: a press
// acts); acted whether the press sent its move.
const atOnce = async (sel, type) => {
  await show(day);
  await away();
  await sleep(600);
  await page.endHold();
  await clearToasts();
  const b = await js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()`);
  if (!b) return null;
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: b[0], y: b[1] });
  const waits = await js(`slk.clickWaits(${b[0]}, ${b[1]})`);
  const from = s.posts.length;
  page.refusedPress('hover and click at once: judged by the cell');
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: b[0], y: b[1], button: 'left', clickCount: 1 });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: b[0], y: b[1], button: 'left', clickCount: 1 });
  await sleep(200);
  const acted = type ? posted(from, type).length === 1 : await js("!document.querySelector('.pn-menu[data-menu=\"row\"]')?.hidden");
  const out = { waits, acted, opened: posted(from, 'open-pinned-thread').length, toast: await toasts() };
  await page.key('Escape');
  await page.endHold();
  await away();
  return out;
};
const moreAtOnce = await atOnce(`${rowSel(quiet)} .pn-more`, '');
const settleAtOnce = await atOnce(`${rowSel(quiet)} .pn-act[data-act="settle-thread"]`, 'settle-thread');
console.log(`INFO hover, click at once: "…" waits ${moreAtOnce?.waits} ms (acted ${moreAtOnce?.acted}); Settle waits ${settleAtOnce?.waits} ms (acted ${settleAtOnce?.acted})`);
check('hover a row and click its Settle at once: the still rule treats it as it treats the "…" (the button stood in its place unseen all along), so the click acts and opens no thread',
  moreAtOnce && settleAtOnce && settleAtOnce.waits === moreAtOnce.waits && settleAtOnce.acted === moreAtOnce.acted && settleAtOnce.acted && !settleAtOnce.opened, { moreAtOnce, settleAtOnce });

// moveUnder rests the pointer on row key's Settle, has slk draw html,
// and presses at the same point ms after the frame that shows it: what
// the still rule said there, what lies there now, and what was sent.
const moveUnder = async (key, html, ms, { first = false } = {}) => {
  await show(day);
  await page.endHold();
  await away();
  await hover(key);
  const b = (await buttons(key))?.find((x) => x.act === 'settle-thread');
  if (!b) return null;
  const [x, y] = centre(b);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await page.untilClickActs([x, y]);
  let firstSent = null;
  if (first) {
    const f0 = s.posts.length;
    await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    await sleep(150);
    firstSent = posted(f0).map((p) => [p.type, keyOf(p)]);
  }
  await clearToasts();
  const want = keysOf(html).join(' ');
  await js(`(() => {
    window.__press = 0;
    addEventListener('pointerdown', (e) => (window.__press = e.timeStamp), { capture: true, once: true });
    window.__drawn = new Promise((done) => {
      const tick = () => {
        if ([...document.querySelectorAll('#pinned .pn-row')].map((r) => r.dataset.key).join(' ') !== ${JSON.stringify(want)}) return requestAnimationFrame(tick);
        const at = document.elementFromPoint(${x}, ${y});
        done({ at: performance.now(), waits: slk.clickWaits(${x}, ${y}), under: at?.closest('.pn-row')?.dataset.key || '', on: at?.closest('.pn-act')?.dataset.act || at?.className || '' });
      };
      tick();
    });
    return 0;
  })()`);
  state.pinned = html;
  s.push('pinned');
  const { at, waits, under, on } = await js('window.__drawn');
  await sleep(ms);
  const from = s.posts.length;
  if (ms < 400) page.refusedPress('a click inside the still time after slk moved a row button under the pointer');
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  await sleep(300);
  const after = Math.round((await js('window.__press')) - at);
  const out = { ms, after, waits, under, on, firstSent, sent: posted(from).map((p) => [p.type, keyOf(p)]), toast: await toasts() };
  await page.endHold();
  return out;
};

// (a) slk reorders the list under a pointer resting on a row's Settle:
// two rows of one height swap, so another row's Settle comes under it.
const [ra, rb] = [listKeys.indexOf(quiet), listKeys.indexOf(quiet) + 1];
const swapped = await js(`(() => {
  const t = document.createElement('template');
  t.innerHTML = ${JSON.stringify(day)};
  const rows = t.content.querySelectorAll('.pn-list > .pn-row');
  rows[${rb}].after(rows[${ra}]);
  return t.innerHTML;
})()`);
for (const ms of [30, 120]) {
  const r = await moveUnder(quiet, swapped, ms);
  check(`(a) slk reorders the rows and another row's Settle comes under the resting pointer: a click about ${ms} ms after the new order shows is refused ("The page moved") and settles nothing`,
    r && r.under === listKeys[rb] && r.on === 'settle-thread' && r.waits > 300 && r.after < 380 && !r.sent.length && /The page moved/.test(r.toast), r);
}
const aLate = await moveUnder(quiet, swapped, 600);
check('(a) a click 600 ms after the new order shows settles the row now under the pointer', aLate && JSON.stringify(aLate.sent) === JSON.stringify([['settle-thread', listKeys[rb]]]), aLate);

// (b) a click on Settle settles the row; slk draws the list without it,
// and the next row moves up under the pointer.
const without = await js(`(() => {
  const t = document.createElement('template');
  t.innerHTML = ${JSON.stringify(day)};
  t.content.querySelector('.pn-list > .pn-row[data-key="${quiet}"]').remove();
  return t.innerHTML;
})()`);
for (const ms of [30, 120]) {
  const r = await moveUnder(quiet, without, ms, { first: true });
  check(`(b) Settle settles its row, the row leaves and the next moves up under the pointer: a second click about ${ms} ms after that shows is refused and settles nothing`,
    r && JSON.stringify(r.firstSent) === JSON.stringify([['settle-thread', quiet]]) && r.under === listKeys[rb] && r.on === 'settle-thread' && r.waits > 300 && r.after < 380 && !r.sent.length && /The page moved/.test(r.toast), r);
}
const bLate = await moveUnder(quiet, without, 600, { first: true });
check('(b) a second click 600 ms after the row left settles the row that moved up', bLate && JSON.stringify(bLate.sent) === JSON.stringify([['settle-thread', listKeys[rb]]]), bLate);

// ---------- the "…" menu and a click elsewhere ----------
// The reader's case: he opens a thread's menu by its "…" with the mouse
// and clicks somewhere else on the page. The menu closes wherever the
// click lands, as every menu of the page does (page.js, outsidePress),
// and the click does nothing else: no thread opens, nothing is sent and
// the view stays. Then a second click on the "…" closes the menu it
// opened. menus-outside.mjs walks every menu so, the Claude Code panel
// among its places.
await show(day);
await page.endHold();
const rowMenuShows = () => js("!document.querySelector('.pn-menu[data-menu=\"row\"]').hidden");
const outsideMenu = "!document.querySelector('.pn-menu[data-menu=\"row\"]').contains(at)";
const pointOn = (selector) => js(`(() => { for (const e of document.querySelectorAll(${JSON.stringify(selector)})) { const r = e.getBoundingClientRect(); if (!r.width) continue; const x = Math.round(r.left + Math.min(r.width / 2, 60)), y = Math.round(r.top + r.height / 2); const at = document.elementFromPoint(x, y); if (at && e.contains(at) && ${outsideMenu}) return [x, y]; } return null; })()`);
const emptyPoint = (inside, not) => js(`(() => { for (let y = innerHeight - 40; y > 20; y -= 12) for (let x = 6; x < innerWidth - 6; x += 12) { const at = document.elementFromPoint(x, y); if (at && ${outsideMenu} && (${JSON.stringify(inside)} ? at.closest(${JSON.stringify(inside)}) : true) && !at.closest(${JSON.stringify(not)}) && !slk.acting(at)) return [x, y]; } return null; })()`);
const elsewhere = [
  ['another row of the sidebar', () => pointOn(`#pinned .pn-row:not([data-key="${quiet}"])`)],
  ["the sidebar's empty space", () => emptyPoint('#pinned', '.pn-stop, button, #keyline')],
  ['a message in the Slack view', () => pointOn('#channel article.msg .body p, #thread article.msg .body p')],
  ['empty ground outside the columns and the sidebar', () => emptyPoint('', '.col, #pinned, #keyline, #held, button, a, input, textarea, article.msg')],
];
const clickedElsewhere = [];
for (const [name, find] of elsewhere) {
  await leaveAll();
  await hover(quiet);
  await page.click(`${rowSel(quiet)} .pn-more`);
  await sleep(150);
  const opened = await rowMenuShows();
  const at = await find();
  const view = await js("document.getElementById('frame').dataset.view");
  const from = s.posts.length;
  if (name === 'a message in the Slack view') await shot('more-menu-open');
  if (at) await page.mouse(at[0], at[1], true);
  await sleep(200);
  if (name === 'a message in the Slack view') await shot('more-menu-clicked-elsewhere');
  clickedElsewhere.push({ name, at, opened, open: await rowMenuShows(), sent: posted(from).map((p) => p.type), view: [view, await js("document.getElementById('frame').dataset.view")] });
}
check('a thread\'s "…" menu, opened with the mouse, closes on a click anywhere else on the page (another row, the sidebar\'s empty space, a message, empty ground), and that click does nothing else: no thread opens, nothing is sent, the view stays',
  clickedElsewhere.every((c) => c.at && c.opened && !c.open && !c.sent.length && c.view[0] === c.view[1]), clickedElsewhere);
await leaveAll();
await hover(quiet);
await page.click(`${rowSel(quiet)} .pn-more`);
await sleep(150);
const openedOnce = await rowMenuShows();
// Past the browser's multi-click time: a press sooner is a double
// click's second, judged against the first (page.js, aimed).
await sleep(550);
await page.click(`${rowSel(quiet)} .pn-more`);
await sleep(150);
check('a second click on the "…" closes the menu it opened', openedOnce && !(await rowMenuShows()), { openedOnce, open: await rowMenuShows() });
await leaveAll();
await away();

// ---------- the 200 px sidebar ----------
await show(day);
await page.size(760, 900);
await page.asReader("slk.pinned.view('thread')");
await sleep(150);
const narrow = [];
for (const key of [...needs, quiet]) {
  await hover(key);
  narrow.push({ key, ...((await buttons(key))?.length ? await layout(key) : {}) });
}
await hover(needs.find((k) => k !== (day.match(/data-open="([^"]*)"/)?.[1])) || needs[0]);
await shot('narrow-needs-row-760');
await hover(quiet);
await shot('narrow-quiet-row-760');
check('in the 200 px sidebar a hovered row\'s buttons stay inside it and apart, every word on a needs row stays whole and uncovered, and the title keeps some room',
  (await js("document.getElementById('pinned').getBoundingClientRect().width")) === 200 && narrow.every((l) => l.shown === 3 && l.inside && l.apart && l.titleClear && l.wordClear && l.wordWhole && l.titleRoom >= 60), narrow);
await page.asReader("slk.pinned.view('slack')");
await page.size(1440, 900);

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
