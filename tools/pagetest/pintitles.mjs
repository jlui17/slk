// A pinned thread's title (pinnedtitle.js, pinnedtitle.css; docs/fork.md,
// "Pinned threads", "Titles"), drawn from the parts slk renders
// (fixture/pintitles, written by internal/ui's TestPinnedTitleFixtures):
// a row shows the title slk keeps, model's or typed, as text, and the
// root's line as its tooltip; a title that lands changes the row's text
// in place, so a press on its way still acts on the same thread, a
// resting pointer's click acts at once, and the row's own buttons keep
// their names, state and menu; two rows alike but for their thread are
// told apart by the press rule; the row menu's Rename… opens a
// one-line field that takes every key typed in it, Enter saves, Esc and
// an IME's Enter do not; Auto rename asks slk. Run on lib.mjs's stub
// with fixture/merged/thread and headless Chrome; every name is invented.
//
//   node tools/pagetest/pintitles.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import path from 'node:path';
import { lookOf, stub, browser, check, done, sleep, esc, fixture } from './lib.mjs';

const base = (n) => {
  const f = path.join(fixture('merged', 'thread'), `${n}.html`);
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
};
const fx = (n) => fs.readFileSync(fixture('pintitles', n), 'utf8');

const state = { pinned: fx('titles.html'), outcomes: [] };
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
if ((await lookOf(page)).look !== 't3') {
  await page.key('e', { ctrl: true });
  await sleep(300);
}
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
const posted = (from, type) => s.posts.slice(from).filter((p) => !type || p.type === type);
const show = async (name) => {
  state.pinned = fx(name);
  s.push('pinned');
  const want = fx(name).match(/class="ttl">([^<]*)/g).length;
  await until(() => js(`document.querySelectorAll('#pinned .pn-row .ttl').length === ${want}`));
  await sleep(60);
};
await until(() => js("!!document.querySelector('#pinned .pn-row') && !!document.querySelector('#thread article.msg')"));
await sleep(300);

// The rows of the day: a typed title with markup, an emoji and
// right-to-left text (the tab's title names its thread), a model's title
// with a task id, an untitled row (its title lands in
// titles-landed.html), a typed title, and a model's title without one.
const unsafe = 'C12/1765200001.000100';
const withID = 'C12/1765200003.000100';
const untitled = 'C12/1765200005.000100';
const typed = 'C12/1765200006.000100';
const noID = 'C14/1765200008.000100';
const unsafeTitle = '<b>"Tiers"</b> & 🚲 תעריפי השכרה';
const rowSel = (k) => `#pinned .pn-row[data-key="${k}"]`;
const rowOf = (k) => js(`(() => { const r = document.querySelector(${JSON.stringify(rowSel(k))}); if (!r) return null; const t = r.querySelector('.ttl'); const b = r.getBoundingClientRect(); return { text: t.textContent, tip: r.title, markup: t.children.length, h: Math.round(b.height), cut: getComputedStyle(t).textOverflow, lineH: Math.round(t.getBoundingClientRect().height) }; })()`);
const rows = {};
for (const k of [withID, noID, untitled, typed, unsafe]) rows[k] = await rowOf(k);
check('a row shows the title slk keeps, the model\'s with or without a task id or the reader\'s, and an untitled row the root\'s line; the tooltip is the root\'s line',
  rows[withID]?.text === '[RENT-31] Weekend refund deposit wording' && rows[withID].tip === 'Refund flow for weekend rentals'
  && rows[noID]?.text === 'Rental tier copy for the kiosk' && rows[noID].tip === 'Kiosk copy for the new rental tiers'
  && rows[untitled]?.text === 'Inventory sync for helmets' && rows[untitled].tip === 'Inventory sync for helmets'
  && rows[typed]?.text === 'Saturday van rota' && rows[typed].tip === 'Van rota for the Saturday market', rows);
await page.asReader("(slk.pinned.view('thread'), true)");
await sleep(150);
const unsafeShown = { row: rows[unsafe], title: await js('document.title') };
check('a title with <, ", &, an emoji and right-to-left text is text in the row and in the tab\'s title, never markup',
  unsafeShown.row?.text === unsafeTitle && unsafeShown.row.markup === 0 && unsafeShown.title.includes(unsafeTitle), unsafeShown);
await page.shot('titles-sidebar-1440.png');

// ---------- a title that lands ----------
// slk sends the part again with the untitled row's title: the row stays
// the element it was, every row keeps its place and height, and the
// title is one line cut with an ellipsis.
const rects = () => js("[...document.querySelectorAll('#pinned .pn-row')].map((r) => { const b = r.getBoundingClientRect(); return [r.dataset.key, Math.round(b.top), Math.round(b.height)].join(' '); }).join('|')");
await js(`(window.__row = document.querySelector(${JSON.stringify(rowSel(untitled))}), 0)`);
const before = await rects();
await show('titles-landed.html');
const landed = { row: await rowOf(untitled), same: await js(`window.__row === document.querySelector(${JSON.stringify(rowSel(untitled))})`), moved: before !== (await rects()) };
check('a title that lands changes the row\'s text in place: the same element, no row moved or grew, one line cut with an ellipsis',
  landed.row?.text === 'Helmet stock sync between kiosks' && landed.same && !landed.moved && landed.row.cut === 'ellipsis' && landed.row.lineH <= 21, landed);
await page.shot('titles-landed-1440.png');

// ---------- an Auto rename that is asked ----------
// slk draws the row busy from the press until the title or the failure
// lands (pinnedTitleItems): the row's slot says "Naming…" beside an arc
// that turns, where its state stood, the row says aria-busy, and neither
// the title nor any row moves or grows.
await show('titles.html');
const restRects = await rects();
const busyOf = (k) => js(`(() => { const r = document.querySelector(${JSON.stringify(rowSel(k))}); const t = r.querySelector('.ttl'), st = r.querySelector('.top .st'); const a = st.querySelector('svg.spin'); const tb = t.getBoundingClientRect(); return { busy: r.getAttribute('aria-busy'), text: t.textContent, titleHas: t.children.length, titleAt: [Math.round(tb.left), Math.round(tb.top)], slot: st.textContent, arc: !!a, spins: a ? getComputedStyle(a).animationName : '', size: a ? parseFloat(getComputedStyle(a).width) : null, busyRows: document.querySelectorAll('#pinned .pn-row[aria-busy="true"]').length }; })()`);
const restRow = await busyOf(untitled);
await show('titles-asked.html');
const askedRow = await busyOf(untitled);
const askedMoved = restRects !== (await rects());
await page.shot('titles-asked-1440.png');
// Under the pointer the row shows its buttons where the slot stood: the
// arc stays alone, turning, with "Naming…" as its tooltip (pinned.css).
const overAsked = await js(`(() => { const r = document.querySelector(${JSON.stringify(rowSel(untitled))}).getBoundingClientRect(); return [Math.round(r.left + 40), Math.round(r.top + 10)]; })()`);
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: overAsked[0], y: overAsked[1] });
await page.eased(); // the row's buttons fade in (motion.css)
// (The arc turns, so its own box grows and shrinks: its size is its
// style's, and its place its slot's, which holds nothing else.)
const hoveredAsked = await js(`(() => { const r = document.querySelector(${JSON.stringify(rowSel(untitled))}), st = r.querySelector('.top .st'), a = st.querySelector('svg.spin'), sb = st.getBoundingClientRect();
  const acts = [...r.querySelectorAll('.pn-act')].filter((b) => getComputedStyle(b).opacity === '1').map((b) => b.getBoundingClientRect());
  return { buttons: acts.length, tip: st.title, letters: parseFloat(getComputedStyle(st).fontSize), arc: a ? parseFloat(getComputedStyle(a).width) : 0, slot: sb.width, spins: a ? getComputedStyle(a).animationName : '', gap: acts.length ? Math.round((Math.min(...acts.map((b) => b.left)) - sb.right) * 10) / 10 : null }; })()`);
await page.shot('titles-asked-hovered-1440.png');
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1100, y: 450 });
await sleep(80);
check('under the pointer the asked row shows its buttons and, of "Naming…", the turning arc alone, 6 px left of them, with the words as its tooltip',
  hoveredAsked.buttons === 2 && hoveredAsked.tip === 'Naming…' && hoveredAsked.letters === 0 && hoveredAsked.arc === 12 && hoveredAsked.slot === 12 && hoveredAsked.spins === 'pn-spin' && hoveredAsked.gap === 6, hoveredAsked);
await show('titles-landed.html');
const answeredRow = await busyOf(untitled);
check('a row whose Auto rename slk is asking about says so in its state\'s slot: aria-busy, and "Naming…" beside a spinning arc where the state stood, on that row alone; the title holds its text alone and did not move, no row moved or grew; both go when the title lands',
  askedRow.busy === 'true' && askedRow.slot === 'Naming…' && askedRow.arc && askedRow.spins === 'pn-spin' && askedRow.size === 12 && askedRow.text === 'Inventory sync for helmets' && askedRow.titleHas === 0
  && String(askedRow.titleAt) === String(restRow.titleAt) && askedRow.busyRows === 1 && !askedMoved && restRow.slot !== 'Naming…'
  && answeredRow.busy === null && answeredRow.slot !== 'Naming…' && answeredRow.text === 'Helmet stock sync between kiosks' && answeredRow.busyRows === 0, { restRow, askedRow, askedMoved, answeredRow });

// A press on its way: the button goes down on the untitled row, the
// title lands, the button comes up: the click opens that thread.
await show('titles.html');
await page.endHold();
const ptOf = (k) => js(`(() => { const r = document.querySelector(${JSON.stringify(rowSel(k))}).getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + 10)]; })()`);
let pt = await ptOf(untitled);
let from = s.posts.length;
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt[0], y: pt[1] });
await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt[0], y: pt[1], button: 'left', clickCount: 1 });
await show('titles-landed.html');
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt[0], y: pt[1], button: 'left', clickCount: 1 });
await sleep(300);
const onItsWay = { shown: (await rowOf(untitled))?.text, opened: posted(from, 'open-pinned-thread').map((p) => `${p.channel}/${p.thread}`) };
check('a title that lands while a press is on its way to the row: the click opens that row\'s thread',
  onItsWay.shown === 'Helmet stock sync between kiosks' && onItsWay.opened.join() === untitled, onItsWay);
await page.endHold();

// A resting pointer: the title lands under it, and the page says a
// click there acts at once (nothing moved); one soon after opens it.
await show('titles.html');
await page.endHold();
pt = await ptOf(untitled);
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt[0], y: pt[1] });
await page.untilClickActs(pt);
await js(`(() => {
  window.__press = 0;
  addEventListener('pointerdown', (e) => (window.__press = e.timeStamp), { capture: true, once: true });
  window.__landed = new Promise((done) => {
    const tick = () => {
      if (document.querySelector(${JSON.stringify(rowSel(untitled) + ' .ttl')})?.textContent !== 'Helmet stock sync between kiosks') return requestAnimationFrame(tick);
      done({ at: performance.now(), waits: slk.clickWaits(${pt[0]}, ${pt[1]}) });
    };
    tick();
  });
  return 0;
})()`);
state.pinned = fx('titles-landed.html');
s.push('pinned');
const { at, waits } = await js('window.__landed');
from = s.posts.length;
await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt[0], y: pt[1], button: 'left', clickCount: 1 });
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt[0], y: pt[1], button: 'left', clickCount: 1 });
await sleep(300);
const resting = { waits, after: Math.round((await js('window.__press')) - at), opened: posted(from, 'open-pinned-thread').map((p) => `${p.channel}/${p.thread}`) };
check('a title that lands under a resting pointer moves nothing: a click right after it (inside the still time) opens that row\'s thread',
  resting.waits === 0 && resting.after < 380 && resting.opened.join() === untitled, resting);
await page.endHold();

// ---------- the row's own buttons, applied in place ----------
// A row applied in place keeps what the page drew on its buttons: their
// names with their keys (nameActs), aria-expanded on the button whose
// menu is open, and that menu's place. A button slk drew anew (Settle
// become Un-settle, Snooze become Wake) is named for its own move.
const showHTML = async (html, ready) => {
  state.pinned = html;
  s.push('pinned');
  await until(() => js(ready));
  await sleep(60);
};
// edited is fixture name with edit (a function's source over the row of
// key, r) applied, as slk would draw it.
const edited = (name, key, edit) => js(`(() => {
  const t = document.createElement('template');
  t.innerHTML = ${JSON.stringify(fx(name))};
  const r = t.content.querySelector(${JSON.stringify(rowSel(key).replace('#pinned ', ''))});
  (${edit})(r, t.content);
  return t.innerHTML;
})()`);
const actsOf = (k) => js(`[...document.querySelectorAll(${JSON.stringify(rowSel(k) + ' .pn-act')})].map((b) => ({ act: b.dataset.act, title: b.title, label: b.getAttribute('aria-label'), expanded: b.getAttribute('aria-expanded') || '' }))`);
const hoverRow = async (k) => {
  const r = await js(`(() => { const r = document.querySelector(${JSON.stringify(rowSel(k))}).getBoundingClientRect(); return [Math.round(r.left + 40), Math.round(r.top + 10)]; })()`);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r[0], y: r[1] });
  await sleep(80);
};
await page.asReader("(slk.pinned.view('slack'), true)");
await show('titles.html');
await page.endHold();
await hoverRow(untitled);
await js(`(window.__acts = [...document.querySelectorAll(${JSON.stringify(rowSel(untitled) + ' .pn-act')})], 0)`);
const actsBefore = await actsOf(untitled);
await show('titles-landed.html');
const actsKept = { before: actsBefore, after: await actsOf(untitled), same: await js(`window.__acts.length === 2 && window.__acts.every((b, i) => b === document.querySelectorAll(${JSON.stringify(rowSel(untitled) + ' .pn-act')})[i])`) };
check('a title that lands on a hovered row keeps its own buttons, the same elements, named with their keys ("Snooze (w)", "Settle (e)")',
  actsKept.same && JSON.stringify(actsKept.after) === JSON.stringify(actsBefore) && actsKept.after.map((b) => b.title).join() === 'Snooze (w),Settle (e)' && actsKept.after.every((b) => b.label === b.title), actsKept);

// The snooze menu opened from the row's Snooze, then the title lands:
// the menu stays open where it was, its button still says so.
await show('titles.html');
await page.endHold();
await hoverRow(untitled);
await page.click(rowSel(untitled) + ' .pn-act[data-act="snooze"]');
await sleep(150);
const menuAt = () => js(`(() => { const m = document.querySelector('.pn-menu[data-menu="snooze"]'); const b = document.querySelector(${JSON.stringify(rowSel(untitled) + ' .pn-act[data-act="snooze"]')}); if (!m || m.hidden || !b) return null; const r = m.getBoundingClientRect(); return { box: [r.left, r.top].map(Math.round).join(), expanded: b.getAttribute('aria-expanded'), button: b === window.__snoozeAct }; })()`);
await js(`(window.__snoozeAct = document.querySelector(${JSON.stringify(rowSel(untitled) + ' .pn-act[data-act="snooze"]')}), 0)`);
const snoozeWas = await menuAt();
await show('titles-landed.html');
const snoozeNow = await menuAt();
check('the snooze menu opened from a row\'s Snooze stays open at the same place when the row\'s title lands, its button the same, aria-expanded="true"',
  snoozeWas?.expanded === 'true' && snoozeNow && snoozeNow.box === snoozeWas.box && snoozeNow.expanded === 'true' && snoozeNow.button, { snoozeWas, snoozeNow });
await page.key('Escape');
await sleep(80);

// The row menu opened from the "…", then the title lands: the "…" keeps
// aria-expanded, and the menu shows the row's items.
await show('titles.html');
await page.endHold();
await hoverRow(untitled);
await page.click(rowSel(untitled) + ' .pn-more');
await sleep(150);
await show('titles-landed.html');
const moreNow = await js(`(() => { const m = document.querySelector('.pn-menu[data-menu="row"]'); return { open: !!m && !m.hidden, expanded: document.querySelector(${JSON.stringify(rowSel(untitled) + ' .pn-more')}).getAttribute('aria-expanded'), items: m ? [...m.querySelectorAll('.pn-ri')].map((i) => i.dataset.action).join() : '' }; })()`);
check('the row menu opened from the "…" stays open when the row\'s title lands, the "…" aria-expanded="true"',
  moreNow.open && moreNow.expanded === 'true' && moreNow.items.includes('rename-thread'), moreNow);
await page.key('Escape');
await sleep(80);

// slk draws the row's Settle as Un-settle and its Snooze as Wake, the
// row in place: each button is named for its own move and key.
await show('titles.html');
const flipped = await edited('titles.html', untitled, `(r) => {
  for (const [from, to, label] of [['settle-thread', 'unsettle-thread', 'Un-settle'], ['snooze', 'wake-thread', 'Wake']]) {
    const b = r.querySelector('.pn-act[data-act="' + from + '"]');
    b.dataset.act = to;
    b.setAttribute('aria-label', label);
  }
}`);
await hoverRow(untitled);
await showHTML(flipped, `!!document.querySelector(${JSON.stringify(rowSel(untitled) + ' .pn-act[data-act="unsettle-thread"]')})`);
const renamed = await actsOf(untitled);
check('a row\'s Settle drawn as Un-settle and Snooze as Wake in place: each button is named for its move and key ("Wake (w)", "Un-settle (e)")',
  renamed.map((b) => `${b.title}|${b.label}`).join() === 'Wake (w)|Wake (w),Un-settle (e)|Un-settle (e)', renamed);

// ---------- two rows alike but for their thread ----------
// Two pinned threads with the same root line and the same title (two
// threads that start with the same command word): the press rule tells
// them apart by the thread's key, which a row's identity holds
// (slk.identity: its data-key, data-channel, data-thread). They swap
// places under a resting pointer: a click within the still time is
// refused and acts on neither.
const twinA = 'C12/1765200007.000100';
const twinB = 'C12/1765200009.000100';
const twins = (first) => edited('titles.html', twinA, `(a, doc) => {
  const b = doc.querySelector('.pn-row[data-key="${twinB}"]');
  for (const r of [a, b]) {
    r.title = 'deploy';
    r.querySelector('.ttl').textContent = 'deploy';
  }
  for (const at of [...a.attributes]) if (!['data-key', 'data-channel', 'data-thread'].includes(at.name)) b.setAttribute(at.name, at.value);
  b.innerHTML = a.innerHTML;
  if (${JSON.stringify(first)} === 'B') {
    const ma = document.createElement('i');
    a.replaceWith(ma);
    b.replaceWith(a);
    ma.replaceWith(b);
  }
}`);
const twinsAB = await twins('A');
const twinsBA = await twins('B');
await showHTML(twinsAB, `document.querySelector(${JSON.stringify(rowSel(twinA) + ' .ttl')})?.textContent === 'deploy'`);
await page.endHold();
const twinPt = await ptOf(twinA);
const identities = await js(`(() => { const r = document.querySelector(${JSON.stringify(rowSel(twinA))}); const c = slk.acting(r.querySelector('.ttl')); return { acting: c === r ? 'the row' : c?.className, row: slk.identity(r) }; })()`);
console.log('identity of a pinned row (slk.identity of what a press on its title acts on):', JSON.stringify(identities));
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: twinPt[0], y: twinPt[1] });
await page.untilClickActs(twinPt);
await js("(document.querySelectorAll('#keyline .toast').forEach((t) => (t.hidden = true)), 0)");
await js(`(() => {
  window.__press = 0;
  addEventListener('pointerdown', (e) => (window.__press = e.timeStamp), { capture: true, once: true });
  window.__swapped = new Promise((done) => {
    const tick = () => {
      if (document.elementFromPoint(${twinPt[0]}, ${twinPt[1]})?.closest('.pn-row')?.dataset.key !== ${JSON.stringify(twinB)}) return requestAnimationFrame(tick);
      done({ at: performance.now(), waits: slk.clickWaits(${twinPt[0]}, ${twinPt[1]}) });
    };
    tick();
  });
  return 0;
})()`);
state.pinned = twinsBA;
s.push('pinned');
const swapped = await js('window.__swapped');
await sleep(30);
from = s.posts.length;
page.refusedPress('a click right after two rows alike but for their thread swapped under the pointer');
await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: twinPt[0], y: twinPt[1], button: 'left', clickCount: 1 });
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: twinPt[0], y: twinPt[1], button: 'left', clickCount: 1 });
await sleep(300);
const twinClick = { identities, waits: swapped.waits, after: Math.round((await js('window.__press')) - swapped.at), opened: posted(from, 'open-pinned-thread').map((p) => `${p.channel}/${p.thread}`), toast: await js("[...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.textContent).join('|')") };
check('two rows with the same root line and title swap places under a resting pointer: a click within the still time is refused and opens neither thread',
  identities.acting === 'the row' && identities.row.includes(twinA) && swapped.waits > 300 && twinClick.after < 380 && !twinClick.opened.length && /The page moved/.test(twinClick.toast), twinClick);
await page.endHold();

// ---------- thread groups ----------
// The untitled row is a member of "Kiosk launch" and the open thread
// (fixture/pintitles/titles-grouped*.html). A title landing on it keeps
// its element, every row's and header's place, and its own buttons; a
// group's header shows the group's name, never a thread's title; a
// folded group still shows the open row, and the title lands there too.
const grouped = 'titles-grouped.html';
const groupedLanded = 'titles-grouped-landed.html';
const headerOf = (id) => js(`(() => { const h = document.querySelector('#pinned .pn-ghead[data-group="${id}"]'); return h ? { tip: h.title, text: h.textContent, expanded: h.getAttribute('aria-expanded') } : null; })()`);
const placesAll = () => js("[...document.querySelectorAll('#pinned .pn-row, #pinned .pn-ghead')].filter((r) => r.getClientRects().length).map((r) => { const b = r.getBoundingClientRect(); return [r.dataset.key, Math.round(b.top), Math.round(b.height)].join(' '); }).join('|')");
await page.asReader("(slk.pinned.view('thread'), true)");
await show(grouped);
await page.endHold();
await hoverRow(untitled);
await js(`(window.__grow = document.querySelector(${JSON.stringify(rowSel(untitled))}), window.__gacts = [...document.querySelectorAll(${JSON.stringify(rowSel(untitled) + ' .pn-act')})], 0)`);
const gBefore = { places: await placesAll(), acts: await actsOf(untitled) };
await show(groupedLanded);
const gLanded = {
  row: await rowOf(untitled),
  same: await js(`window.__grow === document.querySelector(${JSON.stringify(rowSel(untitled))}) && window.__gacts.length === 2 && window.__gacts.every((b, i) => b === document.querySelectorAll(${JSON.stringify(rowSel(untitled) + ' .pn-act')})[i])`),
  inGroup: await js(`!!document.querySelector(${JSON.stringify('#pinned .pn-group[data-group="1"] ' + rowSel(untitled).replace('#pinned ', ''))})`),
  placesSame: (await placesAll()) === gBefore.places,
  acts: await actsOf(untitled),
  header: await headerOf(1),
};
check('a title that lands on a member row of a group keeps its element in the group, every row\'s and header\'s place, and its own buttons and their names; the group\'s header still shows the group\'s name',
  gLanded.row?.text === 'Helmet stock sync between kiosks' && gLanded.same && gLanded.inGroup && gLanded.placesSame && JSON.stringify(gLanded.acts) === JSON.stringify(gBefore.acts)
  && gLanded.header?.tip === 'Kiosk launch' && gLanded.header.text.includes('Kiosk launch') && !gLanded.header.text.includes('Helmet') && !gLanded.header.text.includes('Inventory'), { gBefore, gLanded });

// Folded: the open row stays, and its title lands in place.
await show(grouped);
await page.endHold();
await page.asReader(`(slk.pinnedList.enter('group:1'), slk.keyline())`);
await sleep(60);
await page.key('Enter');
await sleep(120);
await js(`(window.__grow = document.querySelector(${JSON.stringify(rowSel(untitled))}), 0)`);
const folded = { header: await headerOf(1), shows: await js(`!!document.querySelector(${JSON.stringify(rowSel(untitled))})?.getClientRects().length`), places: await placesAll() };
await show(groupedLanded);
const foldedLanded = { row: await rowOf(untitled), same: await js(`window.__grow === document.querySelector(${JSON.stringify(rowSel(untitled))})`), shows: await js(`!!document.querySelector(${JSON.stringify(rowSel(untitled))})?.getClientRects().length`), placesSame: (await placesAll()) === folded.places, header: await headerOf(1) };
check('in a folded group the open row still shows, and a title that lands on it changes its text in place: same element, nothing moves, the header still names the group',
  folded.header?.expanded === 'false' && folded.shows && foldedLanded.row?.text === 'Helmet stock sync between kiosks' && foldedLanded.same && foldedLanded.shows && foldedLanded.placesSame && foldedLanded.header?.tip === 'Kiosk launch' && !foldedLanded.header.text.includes('Helmet'), { folded, foldedLanded });
await page.asReader(`(slk.pinnedList.enter('group:1'), slk.keyline())`);
await sleep(60);
await page.key('Enter');
await sleep(120);

// The grouped row's menu: the group's item beside the title items, each
// with its own key; Rename… there renames that row's thread.
await show(grouped);
await page.endHold();
await page.asReader("(slk.pinned.view('slack'), true)");
await hoverRow(untitled);
await page.click(rowSel(untitled) + ' .pn-more');
await sleep(150);
const gItems = await js(`(() => { const m = document.querySelector('.pn-menu[data-menu="row"]'); return m && !m.hidden ? [...m.querySelectorAll('.pn-ri')].map((i) => i.textContent).join('|') : null; })()`);
await page.key('r');
await sleep(100);
const gField = await js(`(() => { const b = document.querySelector('.pn-rename-box'); const f = b?.querySelector('input'); return b && !b.hidden ? { value: f.value, focused: document.activeElement === f } : null; })()`);
await page.type('Helmets');
from = s.posts.length;
await page.key('Enter');
await sleep(150);
const gRenamed = posted(from);
check('with groups, the row menu\'s items and keys are Snooze… w, Settle e, Move to group… T, Rename… r, Auto rename a, Unpin f; r on a grouped row opens its title field, and Enter renames that thread',
  gItems === 'Snooze…w|Settlee|Move to group…T|Rename…r|Auto renamea|Unpinf' && gField?.value === 'Inventory sync for helmets' && gField.focused
  && gRenamed.length === 1 && gRenamed[0].type === 'rename-thread' && gRenamed[0].title === 'Helmets' && `${gRenamed[0].channel}/${gRenamed[0].thread}` === untitled, { gItems, gField, gRenamed });

// ---------- the row menu ----------
await show('titles.html');
await page.asReader("(slk.pinned.view('slack'), true)");
const menu = () => js(`(() => { const m = document.querySelector('.pn-menu[data-menu="row"]'); return m && !m.hidden ? [...m.querySelectorAll('.pn-ri')].map((i) => i.textContent).join('|') : null; })()`);
const openMenu = async (k) => {
  await page.click(rowSel(k) + ' .pn-more');
  await sleep(100);
};
await openMenu(typed);
const items = await menu();
check('the row\'s "…" has Rename… (r) and Auto rename (a) after Add to group… (T), before Unpin', items === 'Snooze…w|Settlee|Add to group…T|Rename…r|Auto renamea|Unpinf', items);
from = s.posts.length;
await page.key('a');
await sleep(150);
const auto = posted(from);
check('a in the row menu asks slk for a new title of that row\'s thread and opens no field',
  auto.length === 1 && auto[0].type === 'auto-rename-thread' && `${auto[0].channel}/${auto[0].thread}` === typed && !(await js("!document.querySelector('.pn-rename-box').hidden")), auto);

// Rename… opens the field over the row's title, filled and selected.
const field = () => js(`(() => { const b = document.querySelector('.pn-rename-box'); const f = b?.querySelector('input'); if (!b || b.hidden) return null; const r = f.getBoundingClientRect(); const t = document.querySelector(${JSON.stringify(rowSel(typed) + ' .ttl')}).getBoundingClientRect(); return { value: f.value, from: f.selectionStart, to: f.selectionEnd, focused: document.activeElement === f, over: r.top <= t.bottom && r.bottom >= t.top && r.left <= t.left + 8, hint: b.querySelector('.fn')?.textContent || '' }; })()`);
await openMenu(typed);
await page.key('r');
await sleep(100);
const opened = await field();
check('r in the row menu opens a field over the row\'s title, filled with it and selected, the cursor in it, and a hint that says what Empty does',
  opened && opened.value === 'Saturday van rota' && opened.from === 0 && opened.to === opened.value.length && opened.focused && opened.over && opened.hint.includes('Empty goes back to slk\'s title'), opened);
await page.shot('titles-rename-open-1440.png');

// Every key typed in it is a letter of the title, never a key of the
// sidebar or the page.
const where = () => js("({ view: document.getElementById('frame').dataset.view, side: slk.pinnedList.active(), list: slk.list.active(), menus: [...document.querySelectorAll('.pn-menu')].filter((m) => !m.hidden).length, help: !!document.querySelector('[data-layer=help]:not([hidden])') })");
const was = await where();
from = s.posts.length;
const letters = ['T', 'e', 'w', 'f', 's', 'n', 'j', 'k', '?', 'g', 'G', 'h', 'l', '[', ']', 'x', 'p', 'o'];
for (const k of letters) await page.key(k);
const typedIn = { field: await field(), where: await where(), posts: posted(from) };
check('typed in the field, T e w f s n j k ? g G h l [ ] x p o are its letters: nothing is sent, nothing opens, the keyboard stays',
  typedIn.field?.value === letters.join('') && typedIn.field.focused && !typedIn.posts.length && JSON.stringify(typedIn.where) === JSON.stringify(was), { typedIn, was });

// An IME's Enter ends its composition and saves nothing.
await page.cdp('Input.imeSetComposition', { text: 'ひ', selectionStart: 1, selectionEnd: 1 });
await page.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 229 });
await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 229 });
await page.cdp('Input.insertText', { text: 'ひ' });
await sleep(150);
const ime = { field: await field(), posts: posted(from) };
check('an IME\'s Enter during a composition saves nothing and keeps the field open', ime.field?.value === letters.join('') + 'ひ' && !ime.posts.length, ime);

// Esc cancels: nothing is sent, the keyboard is on the row again.
await page.key('Escape');
await sleep(100);
const cancelled = { field: await field(), posts: posted(from), side: await js('slk.pinnedList.active()'), at: await js("slk.rows.lists.find((l) => l.name === 'pinned').key()") };
check('Esc closes the field, sends nothing, and the keyboard is on the row', !cancelled.field && !cancelled.posts.length && cancelled.side && cancelled.at === typed, cancelled);

// Enter saves what is typed, for the row's thread.
await openMenu(typed);
await page.key('r');
await sleep(100);
await page.type(unsafeTitle);
from = s.posts.length;
await page.key('Enter');
await sleep(150);
const saved = { posts: posted(from), field: await field(), at: await js("slk.rows.lists.find((l) => l.name === 'pinned').key()") };
check('Enter sends the title typed (<, ", &, an emoji, right-to-left text as typed) for the row\'s thread, closes the field, and the keyboard is on the row',
  saved.posts.length === 1 && saved.posts[0].type === 'rename-thread' && saved.posts[0].title === unsafeTitle && `${saved.posts[0].channel}/${saved.posts[0].thread}` === typed && !saved.field && saved.at === typed, saved);

// An empty field sends "", which takes the typed title away.
await openMenu(typed);
await page.key('r');
await sleep(100);
await page.key('Backspace');
from = s.posts.length;
await page.key('Enter');
await sleep(150);
const empty = posted(from);
check('Enter on an empty field sends an empty title', empty.length === 1 && empty[0].type === 'rename-thread' && empty[0].title === '', empty);

// Enter twice, quickly: the first saves, the second is the field's too,
// not the row's (the keyboard is back on it): it opens no thread.
const enterKey = async () => {
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' });
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
};
await openMenu(typed);
await page.key('r');
await sleep(100);
await page.type('Dock hours');
from = s.posts.length;
await enterKey();
await enterKey();
await sleep(250);
const twice = { posts: posted(from).map((p) => p.type), field: await field(), side: await js('slk.pinnedList.active()'), at: await js("slk.rows.lists.find((l) => l.name === 'pinned').key()") };
check('Enter twice in the title field saves once and opens no thread: the second Enter, inside the still time, is not the row\'s',
  twice.posts.join() === 'rename-thread' && !twice.field && twice.side && twice.at === typed, twice);

// The field counts characters as slk does: 50 emoji fit (a maxlength of
// 80 would cut them at 40, its UTF-16 units); past 80 characters Enter
// says so and keeps the field open.
await openMenu(typed);
await page.key('r');
await sleep(100);
await page.type('🚐'.repeat(50));
const fifty = await js("[...document.querySelector('.pn-rename').value].length");
await js("(() => { const f = document.querySelector('.pn-rename'); f.select(); return 0; })()");
await page.type('x'.repeat(81));
from = s.posts.length;
await page.key('Enter');
await sleep(150);
const tooLong = { fifty, posts: posted(from).length, field: !!(await field()), toast: await js("[...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.textContent).join('|')") };
check('the title field takes 50 emoji, and past 80 characters Enter keeps it open, sends nothing and says why',
  tooLong.fifty === 50 && tooLong.posts === 0 && tooLong.field && /longer than 80 characters/.test(tooLong.toast), tooLong);
await page.key('Escape');
await sleep(100);

// Jump's pinned rows (jumppinned.go: a .pin-st beside the title) show a
// title in its own direction, as the sidebar's rows do.
const jumpBidi = await js(`(() => {
  const b = document.createElement('button');
  b.className = 'jump-row';
  b.innerHTML = '<span class="nm">x</span><span class="pin-st"></span>';
  document.body.append(b);
  const v = getComputedStyle(b.querySelector('.nm')).unicodeBidi;
  b.remove();
  return v;
})()`);
check('a pinned row in Jump shows its title in its own direction (unicode-bidi: plaintext)', jumpBidi === 'plaintext', jumpBidi);

// The field is a layer: what it covered counts as just uncovered when it
// closes, so a click soon after on the title it covered is refused.
await openMenu(typed);
await page.key('r');
await sleep(100);
pt = await ptOf(typed);
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt[0], y: pt[1] + 8 });
await page.untilClickActs([pt[0], pt[1] + 8]);
await js("(document.querySelectorAll('#keyline .toast').forEach((t) => (t.hidden = true)), 0)");
await page.key('Escape');
const uncovered = { waits: await js(`slk.clickWaits(${pt[0]}, ${pt[1] + 8})`) };
from = s.posts.length;
page.refusedPress('a click on the title the field covered, right after it closed');
await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt[0], y: pt[1] + 8, button: 'left', clickCount: 1 });
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt[0], y: pt[1] + 8, button: 'left', clickCount: 1 });
await sleep(300);
uncovered.opened = posted(from, 'open-pinned-thread').length;
uncovered.toast = await js("[...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.textContent).join('|')");
check('a click on the title the field covered, right after Esc closed it, is refused (the still time) and sends nothing',
  uncovered.waits > 300 && !uncovered.opened && /The page moved/.test(uncovered.toast), uncovered);
await page.endHold();

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
