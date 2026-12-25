// A pinned row's own buttons (pinned.go, pinned.css, pinned.js): a
// hovered row, and the keyboard's row, shows Snooze (Wake on a snoozed
// row) and Settle (Un-settle on a settled one) beside its "…", as T3
// Code's sidebar does. Each sends what its menu item and its key send
// and opens no thread; each takes no Tab stop and names its move and key.
// The page's still rule (page.js) treats them as it treats the "…": a
// click on one at once after the hover acts, and a click on one slk
// moved under the resting pointer (a reorder, or the row above leaving
// after a settle) is refused for the still time. The three buttons stand
// in the right corner of the row's first line, centred on it, where the
// row's slot stood: the slot is hidden whole, but a word that asks for
// the reader keeps its icon alone, 6 px left of the first button, with
// its words as the tooltip, and a snoozed row's Wake says when it wakes.
// The title keeps its whole line, at 1440 and in the 200 px sidebar.
// The slk look draws none of it. Run on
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
const offers = await js(`[...document.querySelectorAll('#pinned .pn-row')].map((r) => ({ key: r.dataset.key, menu: [...r.querySelectorAll('.pn-rowmenu .pn-ri')].map((i) => i.dataset.action).filter((a) => a !== 'unpin-thread' && a !== 'group'), kind: r.dataset.kind, word: r.querySelector('.top .st').textContent, acts: [...r.querySelectorAll('.pn-act')].map((b) => ({ act: b.dataset.act, label: b.getAttribute('aria-label'), title: b.title, tab: b.getAttribute('tabindex'), type: b.type })) }))`);
// A snoozed row's Wake says when it wakes, in the words of the row's slot.
const wakes = (o) => (o.kind === 'snoozed' ? ` · snoozed until ${o.word === 'Tomorrow' ? 'tomorrow' : o.word.replace(/^Until /, '')}` : '');
const nameOf = (o, a) => labels[a.act] + (a.act === 'wake-thread' ? wakes(o) : '');
const offerBad = offers.filter((o) => JSON.stringify(o.acts.map((a) => a.act)) !== JSON.stringify(o.menu) || o.acts.some((a) => a.label !== nameOf(o, a) || a.title !== nameOf(o, a) || a.tab !== '-1' || a.type !== 'button'));
const wakeNames = [...new Set(offers.filter((o) => o.kind === 'snoozed').map((o) => o.acts[0]?.title))];
check('every row has its own buttons: its menu\'s moves but Unpin and the group item (Snooze or Wake, then Settle or Un-settle), each named with its key ("Settle (e)") in its aria-label and title, and none a Tab stop; a snoozed row\'s Wake adds when it wakes ("Wake (w) · snoozed until …")',
  offers.length === keysOf(day).length && offers.every((o) => o.acts.length === 2) && !offerBad.length && wakeNames.length > 0 && wakeNames.every((n) => /^Wake \(w\) · snoozed until \S/.test(n)), { bad: offerBad.slice(0, 4), wakeNames });
const atRest = await js("[...document.querySelectorAll('#pinned .pn-act')].filter((b) => { const c = getComputedStyle(b); return c.opacity !== '0' || c.pointerEvents !== 'none'; }).length");
check('with the pointer off the sidebar and the keyboard elsewhere, no row shows its buttons (each still in its place, unseen and not pressable)', (await js("document.querySelectorAll('#pinned .pn-act').length")) > 0 && atRest === 0, atRest);

// ---------- a hovered row ----------
// slotOf is a row's slot as it is drawn now: whether it shows, its text's
// size, and its icon's box, size and colour.
const slotOf = (key) => js(`(() => {
  const st = document.querySelector(${JSON.stringify(rowSel(key))}).querySelector('.top .st');
  const i = st.querySelector('svg'), ib = i?.getBoundingClientRect(), chip = st.querySelector('.pn-chip');
  const cc = chip && getComputedStyle(chip);
  return { shows: st.getClientRects().length > 0, keep: st.classList.contains('keep'), tip: st.title, text: st.textContent, textSize: parseFloat(getComputedStyle(chip || st).fontSize),
    icon: i && ib.width ? { size: [parseFloat(getComputedStyle(i).width), parseFloat(getComputedStyle(i).height)].join('x'), ink: getComputedStyle(i).color } : null,
    pill: cc ? cc.backgroundColor !== 'rgba(0, 0, 0, 0)' || cc.boxShadow !== 'none' || parseFloat(cc.paddingLeft) > 0 : false };
})()`);
// layout is a row's buttons, its "…" and its words, while it is hovered.
const layout = (key) => js(`(() => {
  const row = document.querySelector(${JSON.stringify(rowSel(key))});
  const rb = row.getBoundingClientRect();
  const shown = [...row.querySelectorAll('.pn-act, .pn-more')].filter((b) => getComputedStyle(b).opacity === '1').map((b) => b.getBoundingClientRect());
  const ttl = row.querySelector('.ttl'), tb = ttl.getBoundingClientRect(), textRight = tb.right - parseFloat(getComputedStyle(ttl).paddingRight);
  const topEl = row.querySelector('.top'), top = topEl.getBoundingClientRect();
  const st = row.querySelector('.top .st'), icon = st.getClientRects().length ? st.querySelector('svg')?.getBoundingClientRect() : null;
  const hits = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  const xs = shown.map((b) => b.left).sort((a, b) => a - b);
  // The first line's text: its last drawn box ends before what stands
  // right of it (the icon that stays, else the first button).
  const texts = [...topEl.children].filter((c) => c !== st && c.getClientRects().length).map((c) => c.getBoundingClientRect().right);
  const mid = (b) => (b.top + b.bottom) / 2;
  return {
    shown: shown.length,
    inside: shown.every((b) => b.left >= rb.left && b.right <= rb.right && b.top >= rb.top && b.bottom <= rb.bottom),
    apart: shown.every((a, i) => shown.every((b, j) => i === j || !hits(a, b))),
    sizes: shown.map((b) => [Math.round(b.width), Math.round(b.height)].join('x')).join(' '),
    gaps: xs.slice(1).map((x, i) => Math.round(x - xs[i] - 24)).join(' '),
    // Centred on the first line: each button's middle is the line's, and
    // none reaches the title's letters (its line box less its leading).
    offCentre: Math.max(...shown.map((b) => Math.abs(mid(b) - mid(top)))),
    titleClear: shown.every((b) => b.bottom <= tb.top + 3),
    titleRoom: Math.round(textRight - tb.left), titleFull: Math.round(textRight - tb.left) >= Math.round(top.width) - 1,
    // In the line's right corner: the last button ends 6 px inside the
    // row's edge. No mask fades the line.
    corner: Math.round(rb.right - parseFloat(getComputedStyle(row).borderRightWidth) - Math.max(...shown.map((b) => b.right))),
    fades: (() => { const c = getComputedStyle(topEl); return (c.maskImage || c.webkitMaskImage) !== 'none'; })(),
    // The icon that stays: whole (no button over it), on the line, 6 px
    // left of the first button.
    iconWhole: !!icon && icon.width > 0 && !shown.some((b) => hits(b, icon)) && icon.top >= top.top && icon.bottom <= top.bottom,
    iconGap: icon ? Math.round((xs[0] - icon.right) * 10) / 10 : null,
    textGap: Math.round((Math.min(xs[0], icon ? icon.left : Infinity) - Math.max(...texts)) * 10) / 10,
    cut: (() => { const ch = topEl.querySelector('.ch'); return ch.scrollWidth > ch.clientWidth ? getComputedStyle(ch).textOverflow : ''; })(),
  };
})()`);
const placed = (l) => l?.shown === 3 && l.inside && l.apart && l.sizes === '24x24 24x24 24x24' && l.gaps === '4 4' && l.offCentre <= 0.5 && l.corner === 6 && !l.fades && l.titleClear && l.titleFull;
await hover(quiet);
const hq = await buttons(quiet);
const others = await js(`[...document.querySelectorAll('#pinned .pn-row:not([data-key="${quiet}"]) .pn-act')].filter((b) => getComputedStyle(b).opacity !== '0').length`);
const lq = hq?.length ? await layout(quiet) : null;
const sq = await slotOf(quiet);
const restHidden = await js(`[...document.querySelectorAll('#pinned .pn-row:not([data-key="${quiet}"]) .top .st')].filter((t) => t.closest('.pn-row').getClientRects().length && (!t.getClientRects().length || parseFloat(getComputedStyle(t).fontSize) === 0)).length`);
check('a hovered row shows its Snooze and Settle beside its "…" in the right corner of its first line, centred on it, each 24 px square and 4 px apart, inside the row; its slot is hidden whole, with no fade, and the line\'s text ends 6 px or more before the buttons; the title keeps its whole line; no other row shows its buttons or hides its slot',
  hq?.length === 2 && hq.every((b) => b.shows) && others === 0 && restHidden === 0 && placed(lq) && !sq.shows && !sq.keep && lq.textGap >= 6, { hq, others, restHidden, lq, sq });
await shot('hovered-row-1440');

// A word that asks for the reader keeps its icon alone: whole, in its
// resting size and colour, 6 px left of Snooze, the words its tooltip,
// and the halted chip's triangle without its pill.
for (const key of needs) {
  await away();
  const rest = await slotOf(key);
  await hover(key);
  const l = (await buttons(key))?.length ? await layout(key) : null;
  const sl = await slotOf(key);
  check(`a hovered row that needs the user (${key}, "${rest.text}"): its buttons stand in the same corner and its title keeps its whole line; of its slot only the icon stays, whole, as large and in the colour it rests in, 6 px left of Snooze, with no pill and no letter, the words its tooltip; the line's text ends 6 px before the icon`,
    placed(l) && rest.shows && rest.keep && rest.textSize > 0 && sl.shows && sl.textSize === 0 && !sl.pill && sl.tip === rest.text && !!rest.icon && sl.icon?.size === rest.icon.size && sl.icon.ink === rest.icon.ink
    && l.iconWhole && l.iconGap === 6 && l.textGap >= 6, { l, rest, sl });
}
await hover(needs.find((k) => k !== (day.match(/data-open="([^"]*)"/)?.[1])) || needs[0]);
await shot('hovered-needs-row-1440');

// Two rows at once: the keyboard's (one that needs the user) and the
// hovered one. Neither draws a part of a word.
await away();
await page.asReader(`(slk.pinnedList.enter(${JSON.stringify(needs[0])}), true)`);
await sleep(80);
await hover(quiet);
const two = { keyboard: await slotOf(needs[0]), hovered: await slotOf(quiet), shown: await js("[...document.querySelectorAll('#pinned .pn-row')].filter((r) => [...r.querySelectorAll('.pn-act')].some((b) => getComputedStyle(b).opacity === '1')).map((r) => r.dataset.key)") };
check('the keyboard\'s row and a hovered row show their buttons at once: the first keeps its state\'s icon alone, the second hides its slot whole',
  JSON.stringify(two.shown.slice().sort()) === JSON.stringify([needs[0], quiet].sort()) && two.keyboard.shows && two.keyboard.textSize === 0 && !!two.keyboard.icon && !two.hovered.shows, two);
await shot('two-rows-with-buttons-1440');
await leaveAll();
await away();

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
const pressedOf = (key) => js(`[...document.querySelector('#pinned .pn-row[data-key="${key}"]').querySelectorAll('.pn-act')].map((b) => ({ act: b.dataset.act, pressed: b.getAttribute('aria-pressed'), fill: getComputedStyle(b).backgroundColor, ink: getComputedStyle(b).color }))`);
const ps = await pressedOf(snoozedKey);
await shot('hovered-snoozed-row-1440');
from = s.posts.length;
const woke = await clickButton(snoozedKey, 'wake-thread');
const wakeSent = posted(from).map((p) => [p.type, keyOf(p)]);
const slotSnoozed = await slotOf(snoozedKey);
check('a snoozed row shows Wake in Snooze\'s place, named with its key and when the row wakes ("Wake (w) · snoozed until …": its slot, hidden whole, said it), and a click on it wakes that row\'s thread at once, opening nothing',
  /^Wake \(w\) · snoozed until \S.*\|Settle \(e\)$/.test(hs?.map((b) => b.label).join('|')) && hs.every((b) => b.shows && b.title === b.label) && !slotSnoozed.shows && woke && JSON.stringify(wakeSent) === JSON.stringify([['wake-thread', snoozedKey]]), { hs, wakeSent });
await page.click('#pinned .pn-shelf[data-shelf="settled"] .pn-shead');
await sleep(120);
const settledKey = await js("[...document.querySelectorAll('#pinned .pn-shelf[data-shelf=\"settled\"] .pn-row')].find((r) => r.getClientRects().length)?.dataset.key || ''");
await hover(settledKey);
const hst = await buttons(settledKey);
const pst = await pressedOf(settledKey);
await shot('hovered-settled-row-1440');
from = s.posts.length;
const unsettled = await clickButton(settledKey, 'unsettle-thread');
const unsettleSent = posted(from).map((p) => [p.type, keyOf(p)]);
check('a settled row shows Un-settle ("Un-settle (e)") in Settle\'s place, and a click on it un-settles that row\'s thread, opening nothing',
  hst?.map((b) => b.label).join('|') === 'Snooze (w)|Un-settle (e)' && hst.every((b) => b.shows) && unsettled && JSON.stringify(unsettleSent) === JSON.stringify([['unsettle-thread', settledKey]]), { hst, unsettleSent });
// Wake carries Snooze's icon and Un-settle Settle's: each is drawn
// pressed, as the open thread's header draws it, and the button beside
// it is not.
const drawnPressed = ([a, b], which) => { const on = which === 0 ? a : b, off = which === 0 ? b : a; return on?.pressed === 'true' && off?.pressed === null && on.fill !== off.fill && on.ink !== off.ink; };
check('a snoozed row\'s Wake and a settled row\'s Un-settle are drawn pressed (aria-pressed, the ink on a fill), and the button beside each is not',
  drawnPressed(ps, 0) && drawnPressed(pst, 1), { ps, pst });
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

// ---------- where the keyboard is after a menu opened with the mouse ----------
// The reader's case: he reads a thread, opens a row's "…" with the mouse
// and closes the menu with Esc. The keyboard is where it was, as after
// the Snooze button beside it: his next j or e is the thread's, not the
// sidebar row's (e there settles a thread).
await show(day);
await page.endHold();
await leaveAll();
const anyMenu = () => js("[...document.querySelectorAll('.pn-menu')].filter((m) => !m.hidden).map((m) => m.dataset.menu).join(',')");
const keysAfter = async (sel) => {
  await hover(quiet);
  await page.click(sel);
  await sleep(150);
  const menu = await anyMenu();
  const during = await js('slk.pinnedList.active()');
  await page.key('Escape');
  await sleep(120);
  if (sel.endsWith('.pn-more')) await shot('more-clicked-then-esc-1440');
  const from = s.posts.length;
  const out = { menu, during, open: await anyMenu(), after: await js('slk.pinnedList.active()'), hints: await js("document.getElementById('hints').textContent.replace(/\\s+/g, ' ').slice(0, 60)") };
  await page.key('e');
  await sleep(150);
  out.sentByE = posted(from).map((p) => p.type);
  await leaveAll();
  await away();
  return out;
};
const afterMore = await keysAfter(`${rowSel(quiet)} .pn-more`);
const afterSnooze = await keysAfter(`${rowSel(quiet)} .pn-act[data-act="snooze"]`);
check('a row\'s "…" clicked with the mouse, then Esc: the keyboard is where it was, not in the sidebar, as after the Snooze button beside it; e then settles no thread',
  afterMore.menu === 'row' && afterSnooze.menu === 'snooze' && [afterMore, afterSnooze].every((a) => !a.open && !a.during && !a.after && !a.sentByE.includes('settle-thread')), { afterMore, afterSnooze });
// With the keyboard in the sidebar on another row, the "…" of a row
// leaves it on that row.
await page.asReader(`slk.pinnedList.enter(${JSON.stringify(needs[0])})`);
await hover(quiet);
await page.click(`${rowSel(quiet)} .pn-more`);
await sleep(150);
await page.key('Escape');
await sleep(120);
const keptRow = await js("({ active: slk.pinnedList.active(), at: document.querySelector('#pinned .pn-stop.at')?.dataset.key || '' })");
check('with the keyboard on another row of the sidebar, a click on a row\'s "…" and Esc leave it on that row', keptRow.active && keptRow.at === needs[0], keptRow);
await leaveAll();
await away();

// ---------- a right-click on a row ----------
// A right-click on a thread's row opens the row's menu at the pointer,
// as Slack's sidebar and T3 Code's do, and the browser's own menu does
// not show; with Shift the browser's menu is his. It opens no thread
// and leaves the keyboard where it was.
const rightClick = async (sel, modifiers = 0) => {
  const at = await js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()`);
  await js("(window.__ctx = null, addEventListener('contextmenu', (e) => setTimeout(() => { window.__ctx = { prevented: e.defaultPrevented }; }), { once: true, capture: true }), 0)");
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at[0], y: at[1] });
  const from = s.posts.length;
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: at[0], y: at[1], button: 'right', clickCount: 1, modifiers });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at[0], y: at[1], button: 'right', clickCount: 1, modifiers });
  await sleep(200);
  const menu = await js(`(() => { const m = [...document.querySelectorAll('.pn-menu')].find((x) => !x.hidden); if (!m) return null; const r = m.getBoundingClientRect(); return { menu: m.dataset.menu, items: [...m.querySelectorAll('.pn-ri .nm')].map((i) => i.textContent), left: Math.round(r.left), top: Math.round(r.top), inWindow: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight }; })()`);
  return { at, ctx: await js('window.__ctx'), menu, sent: posted(from).map((p) => p.type), keysInSidebar: await js('slk.pinnedList.active()') };
};
await show(day);
await page.endHold();
await leaveAll();
const rcRow = await rightClick(`${rowSel(quiet)} .ttl`);
await shot('right-click-row-menu');
const viaMore = await (async () => {
  await page.key('Escape');
  await away();
  await sleep(550);
  await hover(quiet);
  await page.click(`${rowSel(quiet)} .pn-more`);
  await sleep(150);
  const items = await js("[...document.querySelectorAll('.pn-menu[data-menu=\"row\"] .pn-ri .nm')].map((i) => i.textContent)");
  await page.key('Escape');
  await away();
  return items;
})();
check('a right-click on a thread\'s title opens the row\'s menu at the pointer (the items its "…" shows), the browser\'s own menu does not show, no thread opens and the keyboard stays out of the sidebar',
  rcRow.ctx?.prevented && rcRow.menu?.menu === 'row' && rcRow.menu.inWindow && Math.abs(rcRow.menu.left - rcRow.at[0]) <= 1 && rcRow.menu.top >= rcRow.at[1] && rcRow.menu.top <= rcRow.at[1] + 8 && viaMore.length > 0 && JSON.stringify(rcRow.menu.items) === JSON.stringify(viaMore) && !rcRow.sent.length && !rcRow.keysInSidebar, { rcRow, viaMore });
await sleep(550);
const rcShift = await rightClick(`${rowSel(quiet)} .ttl`, 8);
check('Shift and a right-click leave the browser its own menu: the page opens none', rcShift.ctx && !rcShift.ctx.prevented && !rcShift.menu && !rcShift.sent.length, rcShift);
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
check('in the 200 px sidebar a hovered row\'s buttons stay inside it, apart, in its first line\'s right corner, the title keeps its whole line, the line\'s text ends before them and a state\'s icon that stays is whole',
  (await js("document.getElementById('pinned').getBoundingClientRect().width")) === 200 && narrow.every((l) => placed(l) && l.textGap >= 6 && (l.iconGap === null || (l.iconWhole && l.iconGap === 6))), narrow);
await page.asReader("slk.pinned.view('slack')");
await page.size(1440, 900);

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
