// The notice of a move on a pinned thread (settle, snooze, wake, unpin,
// pin; pinned.js, pinned.css) as a toast in the window's top right
// corner, below the column headers, as T3 Code places its toasts: never
// in the sidebar, whose rows no longer move when one comes or goes. It
// says slk's words (what happened, the thread's title) and offers Undo
// (u), which sends the undo of that notice's move; it takes no Tab stop
// and never the cursor; it goes after 5 s, held while the pointer is on
// it, at once by its close button. The page's still rule (page.js)
// treats it as it treats the hold's banner: a press on it reaches
// nothing under it, its Undo is refused for the still time after it
// appears or after another notice takes its place, and what it covered
// counts as just uncovered when it goes. It hides none of the controls
// that matter (the thread's header, the Claude Code panel's Stop, Allow
// and Deny, the reply box's Send), in the thread view with and without
// the panel, in the Slack view and in a narrow window. The slk look
// draws none of it. Run on lib.mjs's stub with slk's own parts
// (fixture/pinned, fixture/session, fixture/threadstate) and headless
// Chrome; every name is invented.
//
//   node tools/pagetest/notice-toast.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import path from 'node:path';
import { lookOf, stub, browser, check, done, sleep, esc, fixture, shots } from './lib.mjs';

const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const base = (n) => {
  const f = path.join(fixture('merged', 'thread'), `${n}.html`);
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
};
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const day = read('pinned', 'day.html');
const noticeRow = read('pinned', 'notice-row.html');
const N = noticeRow.match(/<div class="pn-notice"[^>]*data-id="(\d+)" data-ring="([^"]+)"[^>]*>.*?<b>([^<]+)<\/b><span class="tt">([^<]+)<\/span>/);
const notice = { id: Number(N[1]), ring: N[2], what: N[3], title: N[4] };
// another is the same part with a newer notice: another move, its own id.
// withNotice is html (a pinned part) with slk's notice of a move on
// ring's thread, as Go draws it: its own id and words, with or without
// Undo.
const NOTICE = noticeRow.match(/<div class="pn-notice"[^>]*>.*?<\/div>/)[0];
const withNotice = (html, { id, what = 'Settled', ring = notice.ring, undo = true }) => {
  const [ch, th] = ring.split('/');
  let n = NOTICE.replace(/data-id="\d+"/, `data-id="${id}"`).replace(/data-ring="[^"]*"/, `data-ring="${ring}"`).replace(/data-channel="[^"]*"/, `data-channel="${ch}"`).replace(/data-thread="[^"]*"/, `data-thread="${th}"`).replace(/<b>[^<]*<\/b>/, `<b>${what}</b>`);
  if (!undo) n = n.replace('<button type="button" class="pn-undo" tabindex="-1">Undo</button>', '');
  return html.replace('<div class="pn-snooze"', `${n}<div class="pn-snooze"`);
};
const groups = read('pinned', 'groups.html');
const another = (html, id, what) => html.replace(`data-id="${notice.id}"`, `data-id="${id}"`).replace(`<b>${notice.what}</b>`, `<b>${what}</b>`);

// The thread (merged/thread) and the sidebar (fixture/pinned); with
// panel 'asks' the open thread's state and its Claude Code panel asking,
// with 'settled' a settled thread, whose line under the header offers
// Un-settle.
const state = { pinned: day, panel: '', outcomes: [], toasts: [] }; // toasts: [id, text], what slk said about the page's action
const tsPart = (n) => (state.panel === 'settled' ? read('threadstate', 'settled', `${n}.html`) : quiet(n));
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel', 'channel-box'].map((n) => [n, () => base(n)])),
  head: () => (state.panel ? tsPart('head') : base('head')),
  thread: () => (state.panel ? tsPart('thread') : base('thread')),
  box: () => (state.panel ? tsPart('box') : base('box')),
  'thread-state': () => (state.panel === 'asks' ? read('session', 'asks', 'thread-state.html') : state.panel === 'settled' ? read('threadstate', 'settled', 'thread-state.html') : ''),
  session: () => (state.panel === 'asks' ? read('session', 'asks', 'session.html') : ''),
  pinned: () => state.pinned,
  outcomes: () => '<div>' + state.outcomes.map(([id, st]) => `<i data-id="${esc(id)}" data-state="${st}"></i>`).join('') + '</div>',
  toasts: () => '<div>' + state.toasts.map(([id, t]) => `<i data-id="${id}">${esc(t)}</i>`).join('') + '</div>',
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
await page.timedPresses();
const { look } = await lookOf(page);
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
const posted = (from, type) => s.posts.slice(from).filter((p) => !type || p.type === type);
const toastsSaid = () => js("[...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.textContent).join('|')");
// holdEnded ends a hold that stands, as the reader does, saying which.
const holdEnded = async (where) => {
  const b = await page.banner();
  if (await page.endHold()) console.log(`INFO a hold stood ${where}: ${JSON.stringify(b)}`);
};
const clearSaid = () => js("(document.querySelectorAll('#keyline .toast').forEach((t) => (t.hidden = true)), 0)");
const away = async () => {
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 700, y: 500 });
  await sleep(60);
};
// toast is the toast as the page shows it now, or null while none shows.
const toast = () => js(`(() => {
  const t = document.getElementById('pn-toast');
  if (!t || t.hidden || !t.getClientRects().length || getComputedStyle(t).display === 'none') return null;
  const r = t.getBoundingClientRect();
  const u = t.querySelector('.pn-undo'), x = t.querySelector('.pn-close');
  const ub = u?.getBoundingClientRect();
  return {
    box: [r.left, r.top, r.right, r.bottom], w: innerWidth, h: innerHeight,
    what: t.querySelector('.t b')?.textContent || '', title: t.querySelector('.tt')?.textContent || '', live: t.closest('[aria-live]')?.getAttribute('aria-live') || '', lives: document.querySelectorAll('#toasts [aria-live], #toasts [role="status"]').length,
    undo: u ? { label: u.getAttribute('aria-label'), title: u.title, tab: u.getAttribute('tabindex'), at: [Math.round(ub.left + ub.width / 2), Math.round(ub.top + ub.height / 2)] } : null,
    close: x ? { label: x.getAttribute('aria-label'), tab: x.getAttribute('tabindex') } : null,
    inSidebar: !!t.closest('#pinned'),
  };
})()`);
// show has slk send html as the pinned part, and waits until the page
// shows its notice (or none).
const show = async (html) => {
  state.pinned = html;
  s.push('pinned');
  const id = html.match(/class="pn-notice"[^>]*data-id="(\d+)"/)?.[1] || '';
  await until(() => js(`(document.querySelector('#pinned .pn')?.outerHTML.match(/class="pn-notice"[^>]*data-id="(\\d+)"/)?.[1] || '') === ${JSON.stringify(id)}`));
  await sleep(80);
};
const asReaderIn = async (expr) => {
  await page.asReader(expr);
  await sleep(80);
};

await until(() => js("!!document.querySelector('#pinned .pn-row') && !!document.querySelector('#thread article.msg')"));
await sleep(300);

if (look !== 't3') {
  await show(day);
  await show(noticeRow);
  check('slk: the slk look shows no toast for a pinned move', !(await toast()), await toast());
  check('no script errors', !page.scriptErrors().length, page.scriptErrors());
  done();
}

// ---------- where it shows, and the sidebar that no longer moves ----------
await show(day);
await asReaderIn("slk.pinned.view('thread')");
await away();
const sideOf = () => js(`(() => {
  const rows = [...document.querySelectorAll('#pinned .pn-list .pn-row, #pinned .pn-shead, #pinned .pn-sessline')].filter((r) => r.getClientRects().length).map((r) => (r.dataset.key || r.className) + '@' + Math.round(r.getBoundingClientRect().top));
  const foot = document.querySelector('#pinned .pn-foot');
  const n = document.querySelector('#pinned .pn-notice');
  return { rows, foot: Math.round(foot.getBoundingClientRect().height), footText: [...foot.querySelectorAll('.pn-shead, .pn-sessline')].map((e) => e.textContent).join('|'), noticeShows: !!n && n.getClientRects().length > 0 && getComputedStyle(n).display !== 'none' };
})()`);
const before = await sideOf();
await show(noticeRow);
const t1 = await toast();
const during = await sideOf();
const ring = await js("document.querySelector('#pinned .pn-ring')?.dataset.key || ''");
check('a move\'s notice shows as a toast in the window\'s top right corner, below the column headers, at most 360 px wide, out of the sidebar',
  !!t1 && !t1.inSidebar && t1.box[2] <= t1.w - 8 && t1.box[2] >= t1.w - 40 && t1.box[1] >= 52 && t1.box[1] <= 130 && t1.box[2] - t1.box[0] <= 360.5, t1);
check('it says slk\'s words: what happened over the thread\'s title, in the toasts\' one polite live region',
  t1?.what === notice.what && t1.title === notice.title && t1.live === 'polite' && t1.lives === 0, { t1, notice });
check('its Undo is named with its key ("Undo (u)") and its close button "Dismiss"; neither is a Tab stop',
  t1?.undo?.label === 'Undo (u)' && t1.undo.title === 'Undo (u)' && t1.undo.tab === '-1' && t1.close?.label === 'Dismiss' && t1.close.tab === '-1', t1);
check('the sidebar shows no notice and its rows, shelves and sessions line stay where they were; the moved row still rings',
  !during.noticeShows && JSON.stringify(during.rows) === JSON.stringify(before.rows) && during.foot === before.foot && during.footText === before.footText && ring === notice.ring, { before, during, ring });
await page.shot('toasts-thread-view-1440.png');
// A confirmation while it shows goes under it, and a later confirmation
// takes that one's place: two toasts at most, the move's where it was.
await js("(slk.toast('Copied the text', 'done'), 0)");
await sleep(80);
await js("(slk.toast('Copied the link to this message', 'done'), 0)");
await sleep(80);
const withUndo = await js("[...document.querySelectorAll('#toasts > *')].filter((c) => c.getClientRects().length).map((c) => ({ id: c.id, words: c.querySelector('.t b')?.textContent || '', top: c.getBoundingClientRect().top }))");
check('a confirmation while it shows goes under it, and a later confirmation takes that one\'s place: two toasts at most, the move\'s where it was',
  withUndo.length === 2 && withUndo[0].id === 'pn-toast' && Math.abs(withUndo[0].top - t1.box[1]) <= 1 && withUndo[1].words === 'Copied the link to this message' && withUndo[1].top > withUndo[0].top, { withUndo, t1: t1?.box });
await page.shot('toasts-undo-and-a-confirmation-1440.png');
// A word of slk's own, which may be a failure, takes the confirmation's
// place beside the move's toast, and a confirmation that comes then is
// said in the key line: two toasts at most, and none takes slk's word's
// place.
state.toasts.push([1, 'Marked unread.']);
s.push('toasts');
await until(() => js("[...document.querySelectorAll('#toasts .toast-card .t b')].some((b) => b.textContent === 'Marked unread')"));
await js("(slk.toast('Copied the code', 'done'), 0)");
await sleep(80);
const three = await js("({ toasts: [...document.querySelectorAll('#toasts > *')].filter((c) => c.getClientRects().length).map((c) => c.id || c.querySelector('.t b')?.textContent || ''), line: document.querySelector('#keyline .toast:not([hidden])')?.title || '' })");
check('with the move\'s toast and a word of slk\'s showing, a confirmation is said in the key line: two toasts at most, and none takes the place of slk\'s word',
  JSON.stringify(three.toasts) === JSON.stringify(['pn-toast', 'Marked unread']) && three.line === 'Copied the code', three);
// Both are closed here, so the move's toast still shows for what follows.
await js("(document.querySelector('#toasts .toast-card .toast-x').click(), slk.untoast(), 0)");

await holdEnded('---------- Undo, by click and by key ');
// ---------- Undo, by click and by key ----------
let from = s.posts.length;
if (t1?.undo) await page.click('#pn-toast .pn-undo');
await sleep(150);
const clicked = posted(from, 'undo-thread-move');
const [rc, rt] = notice.ring.split('/');
check('a click on Undo sends the undo of that notice\'s move, for its thread', clicked.length === 1 && clicked[0].move === notice.id && clicked[0].channel === rc && clicked[0].thread === rt, posted(from));

await holdEnded("u from the thread's column, and from ");
// u from the thread's column, and from the sidebar, while a toast shows.
await show(day);
await show(another(noticeRow, notice.id + 1, 'Settled'));
await away();
await until(async () => (await toast()) !== null);
await sleep(450);
await asReaderIn('(slk.pinnedList.leave(), slk.focusColumn(thread), true)');
from = s.posts.length;
await page.key('u');
await sleep(150);
const byKey = posted(from, 'undo-thread-move');
await show(day);
await show(another(noticeRow, notice.id + 2, 'Snoozed until Tomorrow'));
await sleep(450);
await asReaderIn('(slk.pinnedList.enter(), true)');
from = s.posts.length;
await page.key('u');
await sleep(150);
const bySide = posted(from, 'undo-thread-move');
await asReaderIn('(slk.pinnedList.leave(), true)');
await show(day);
await sleep(100);
from = s.posts.length;
await page.key('u');
await sleep(150);
const noToast = posted(from, 'undo-thread-move');
check('u undoes the move of the toast that shows, from the thread\'s column and from the sidebar; with no toast, u sends no undo',
  byKey.length === 1 && byKey[0].move === notice.id + 1 && bySide.length === 1 && bySide[0].move === notice.id + 2 && !noToast.length, { byKey, bySide, noToast });

// ---------- a menu opened where the toast shows ----------
// The More menu of the thread's first message opens under its bar, in
// the corner where the toast shows. A toast and an open menu are never
// in the same place, and the offer to undo is not lost to a menu: the
// toast is out of sight while the menu is open (u undoes nothing then:
// the menu has the keys) and back when the menu closes within its 5 s,
// its Undo as before.
// Those 5 s run on the page's clock, and a loaded machine can take
// longer over these steps. So the row reads that clock: once the toast
// is back the pointer comes on its words, which holds it as a reader's
// does, and a try that got there over 4 s after the notice was sent
// proves nothing and is run again.
if (look === 't3') {
  const seen = () => js("(() => { const t = document.getElementById('pn-toast'); if (!t || !t.getClientRects().length || getComputedStyle(t).visibility === 'hidden') return null; const r = t.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); })()");
  const menus = () => js(`slk.layers.filter((l) => l.open() && l.el?.()).map((l) => { const r = l.el().getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); })`);
  let m;
  for (let tries = 1; tries <= 4; tries++) {
    const id = notice.id + 70 + tries;
    await show(day);
    await away();
    await asReaderIn('(slk.pinnedList.leave(), slk.focusColumn(thread), true)');
    for (let i = 0; i < 4; i++) await page.key('k');
    const first = await js("slk.selected()?.id === document.querySelector('#thread article.msg').id");
    const sent = await js('performance.now()');
    await show(another(noticeRow, id, 'Settled'));
    await until(async () => (await seen()) !== null);
    const corner = await seen();
    await page.key('M');
    await until(async () => (await menus()).length === 1);
    const menu = (await menus())[0];
    await until(async () => (await seen()) === null, 500);
    const under = await seen();
    from = s.posts.length;
    await page.key('u');
    await sleep(150);
    const menuKey = posted(from, 'undo-thread-move').length;
    await page.key('Escape');
    await until(async () => (await seen()) !== null, 2000);
    const back = await seen();
    if (back) await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: back[0] + 30, y: back[1] + 16 });
    const held = Math.round((await js('performance.now()')) - sent);
    await sleep(450);
    from = s.posts.length;
    await page.key('u');
    await sleep(150);
    const undone = posted(from, 'undo-thread-move');
    const meet = !!menu && !!corner && menu[0] < corner[2] && menu[2] > corner[0] && menu[1] < corner[3] && menu[3] > corner[1];
    m = { tries, late: held > 4000, held, first, meet, menu, corner, under, menuKey, back, undone, undoes: undone.length === 1 && undone[0].move === id };
    if (!m.late) break;
  }
  check('a menu opened where the toast with Undo shows puts the toast out of sight, and u then undoes nothing', !m.late && m.first && m.meet && m.under === null && m.menuKey === 0, m);
  check('... and when the menu closes within the toast\'s 5 s the toast is back, and u undoes its move', !m.late && !!m.back && m.undoes, m);
  await show(day);
  await away();
}

await holdEnded('The cursor stays in the box through a');
// The cursor stays in the box through a toast and its Undo.
await asReaderIn("(document.getElementById('box').focus(), true)");
await page.type('the dock');
await show(another(noticeRow, notice.id + 3, 'Settled'));
await sleep(450);
from = s.posts.length;
const boxToast = !!(await toast());
if (boxToast) await page.click('#pn-toast .pn-undo');
await sleep(150);
const cursor = await js("({ in: document.activeElement?.id, text: document.getElementById('box').value })");
check('a toast and a click on its Undo leave the cursor and the text in the box', boxToast && posted(from, 'undo-thread-move').length === 1 && cursor.in === 'box' && cursor.text === 'the dock', { boxToast, cursor });
await asReaderIn("(() => { const b = document.getElementById('box'); b.value = ''; b.dispatchEvent(new Event('input', { bubbles: true })); b.blur(); return true; })()");
await show(day);

await holdEnded('---------- how long it stays --------');
// ---------- how long it stays ----------
await away();
const t0 = Date.now();
await show(another(noticeRow, notice.id + 4, 'Settled'));
await until(async () => !(await toast()), 9000);
const stayed = Date.now() - t0;
await show(another(noticeRow, notice.id + 5, 'Settled'));
const held = await toast();
if (held) await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round((held.box[0] + held.box[2]) / 2) - 40, y: Math.round(held.box[1] + 10) });
await sleep(6500);
const stillThere = !!(await toast());
await away();
const t2 = Date.now();
await until(async () => !(await toast()), 9000);
const after = Date.now() - t2;
await show(another(noticeRow, notice.id + 6, 'Settled'));
await sleep(450);
if (await toast()) await page.click('#pn-toast .pn-close');
await sleep(100);
const closed = !(await toast());
check('a toast goes about 5 s after it shows; the pointer on it holds it, and it goes after the time it had left once the pointer leaves; its close button takes it away at once',
  stayed >= 4500 && stayed <= 6500 && stillThere && after >= 2000 && after <= 6000 && closed, { stayed, stillThere, after, closed });

await holdEnded('---------- the still rule ----------');
// ---------- the still rule ----------
// undoPoint is where Undo shows on a toast (learned once, then gone).
await show(day);
await show(another(noticeRow, notice.id + 7, 'Settled'));
const learned = await toast();
const at = learned?.undo?.at || null;
await show(day);
await sleep(200);
// coverAt is a point in the toast's box, off its buttons, over a message
// of the thread (a press there selects it) once the toast is gone.
const coverAt = learned ? await js(`(() => {
  const [l, t, r, b] = ${JSON.stringify(learned.box)};
  for (let y = t + 8; y < b - 4; y += 6) for (let x = l + 12; x < r - 120; x += 12) {
    const e = document.elementFromPoint(x, y);
    if (e?.closest('.stream-in article.msg') && !slk.acting(e)) return [Math.round(x), Math.round(y)];
  }
  return null;
})()`) : null;
// arrive rests the pointer at the Undo's point, has slk send html, and
// presses there ms after the frame that shows its toast: what the still
// rule said there, what was sent, and what the key line said.
const arrive = async (html, ms, { first = null } = {}) => {
  await page.endHold();
  await away();
  if (first) {
    await show(first);
    await until(async () => !!(await toast()));
  }
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at[0], y: at[1] });
  await page.untilClickActs(at);
  await clearSaid();
  const id = html.match(/class="pn-notice"[^>]*data-id="(\d+)"/)?.[1] || '';
  await js(`(() => {
    window.__press = 0;
    addEventListener('pointerdown', (e) => (window.__press = e.timeStamp), { capture: true, once: true });
    window.__drawn = new Promise((done) => {
      const tick = () => {
        const t = document.getElementById('pn-toast');
        const shown = t && !t.hidden ? (t.querySelector('.pn-undo')?.dataset.move || '') : '';
        if (shown !== ${JSON.stringify(id)}) return requestAnimationFrame(tick);
        done({ at: performance.now(), waits: slk.clickWaits(${at[0]}, ${at[1]}) });
      };
      tick();
    });
    return 0;
  })()`);
  state.pinned = html;
  s.push('pinned');
  const drawn = await js('window.__drawn');
  const from = s.posts.length;
  if (ms < 400) page.refusedPress('a click inside the still time after a toast came under the pointer', { at: drawn.at + ms });
  else await sleep(ms);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: at[0], y: at[1], button: 'left', clickCount: 1 });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at[0], y: at[1], button: 'left', clickCount: 1 });
  await sleep(250);
  const out = { ms, waits: drawn.waits, after: Math.round((await js('window.__press')) - drawn.at), sent: posted(from).map((p) => `${p.type} ${p.move ?? ''}`.trim()), said: await toastsSaid() };
  await page.endHold();
  await show(day);
  return out;
};
if (at) {
  // A toast that appears under the resting pointer.
  for (const ms of [30, 120]) {
    const r = await arrive(another(noticeRow, notice.id + 10 + ms, 'Settled'), ms);
    check(`a toast appears under the resting pointer: a click on its Undo about ${ms} ms after it shows is refused ("The page moved") and sends nothing`, r.waits > 300 && r.after < 380 && !r.sent.length && /The page moved/.test(r.said), r);
  }
  const late = await arrive(another(noticeRow, notice.id + 20, 'Settled'), 600);
  console.log(`INFO a toast under the resting pointer: its Undo waits ${late.waits} ms after it shows`);
  check('a click 600 ms after the toast shows undoes its move', JSON.stringify(late.sent) === JSON.stringify([`undo-thread-move ${notice.id + 20}`]), late);

  // A second notice takes the place of the one under the pointer.
  for (const ms of [30, 120]) {
    const first = another(noticeRow, notice.id + 30 + ms, 'Settled');
    const second = another(noticeRow, notice.id + 40 + ms, 'Snoozed until Tomorrow');
    const r = await arrive(second, ms, { first });
    check(`a second notice takes the place of the toast under the pointer: a click on Undo about ${ms} ms after it shows never undoes the second move (refused, or the first)`,
      !r.sent.includes(`undo-thread-move ${notice.id + 40 + ms}`) && (!r.sent.length ? /The page moved/.test(r.said) : JSON.stringify(r.sent) === JSON.stringify([`undo-thread-move ${notice.id + 30 + ms}`])), r);
  }

  // The toast goes from under the resting pointer (slk draws no notice):
  // the message it covered counts as just uncovered.
  for (const ms of coverAt ? [30, 120] : []) {
    const at = coverAt;
    await page.endHold();
    await away();
    await show(another(noticeRow, notice.id + 50 + ms, 'Settled'));
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at[0], y: at[1] });
    await page.untilClickActs(at);
    await clearSaid();
    const sel = await js("slk.selected()?.id || ''");
    await js(`(() => {
      window.__press = 0;
      addEventListener('pointerdown', (e) => (window.__press = e.timeStamp), { capture: true, once: true });
      window.__gone = new Promise((done) => { const tick = () => { const t = document.getElementById('pn-toast'); if (t && !t.hidden) return requestAnimationFrame(tick); done({ at: performance.now(), under: document.elementFromPoint(${at[0]}, ${at[1]})?.closest('article.msg') ? 'msg' : document.elementFromPoint(${at[0]}, ${at[1]})?.tagName || '' }); }; tick(); });
      return 0;
    })()`);
    state.pinned = day;
    s.push('pinned');
    const gone = await js('window.__gone');
    const from = s.posts.length;
    page.refusedPress('a click inside the still time after the toast went from under the pointer', { at: gone.at + ms });
    await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: at[0], y: at[1], button: 'left', clickCount: 1 });
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at[0], y: at[1], button: 'left', clickCount: 1 });
    await sleep(250);
    const r = { ms, under: gone.under, after: Math.round((await js('window.__press')) - gone.at), sent: posted(from).map((p) => p.type), sel: await js("slk.selected()?.id || ''"), selWas: sel, said: await toastsSaid() };
    await page.endHold();
    check(`the toast goes from under the resting pointer: a click about ${ms} ms later does not reach the message it covered (refused, nothing sent or selected)`, r.under === 'msg' && r.after < 380 && !r.sent.length && r.sel === r.selWas && /The page moved/.test(r.said), r);
  }
  if (!coverAt) check('a message lies under the toast\'s box, for the rows on what it covers', false, learned?.box);

  // u just as a toast shows acts on nothing.
  await away();
  await asReaderIn('(slk.pinnedList.leave(), slk.focusColumn(thread), true)');
  await clearSaid();
  const toastShows = page.whenTrue("(() => { const t = document.getElementById('pn-toast'); return !!t && !t.hidden; })()");
  state.pinned = another(noticeRow, notice.id + 60, 'Settled');
  s.push('pinned');
  const toastAt = await toastShows;
  from = s.posts.length;
  await page.key('u', { unseen: true, at: toastAt == null ? null : toastAt + 150 });
  await sleep(150);
  const early = { sent: posted(from, 'undo-thread-move').length, said: await toastsSaid() };
  check('u pressed as a toast shows undoes nothing and says the notice just changed', !early.sent && /The notice just changed/.test(early.said), early);
  await show(day);
} else {
  check('the still rule rows ran (a toast with Undo showed)', false, null);
}

// ---------- a notice without Undo ----------
// (a failed Auto rename, say): its words and its close button, and u
// does nothing for it.
await holdEnded('before a notice without Undo');
await show(day);
await away();
await asReaderIn('(slk.pinnedList.leave(), slk.focusColumn(thread), true)');
await show(withNotice(day, { id: notice.id + 200, what: 'Auto rename failed. The title stays.', undo: false }));
await sleep(450);
const noUndo = await toast();
await clearSaid();
from = s.posts.length;
await page.key('u');
await sleep(150);
const noUndoKey = { sent: posted(from).map((p) => p.type), said: await toastsSaid() };
await page.shot('toasts-no-undo-1440.png');
check('a notice without Undo shows its words with the close button only, and u then sends nothing and says nothing',
  noUndo?.what === 'Auto rename failed. The title stays.' && !noUndo.undo && noUndo.close?.label === 'Dismiss' && !noUndoKey.sent.length && !noUndoKey.said, { noUndo, noUndoKey });

// ---------- a grouped thread ----------
await show(groups);
const member = await js("document.querySelector('#pinned .pn-list .pn-group .pn-row')?.dataset.key || ''");
const loose = await js("document.querySelector('#pinned .pn-list .pn-row:not([data-group])')?.dataset.key || ''");
await away();
await show(withNotice(groups, { id: notice.id + 210, ring: member }));
const grouped = await toast();
const groupedRing = await js("document.querySelector('#pinned .pn-ring')?.dataset.key || ''");
await sleep(450);
from = s.posts.length;
if (grouped?.undo) await page.click('#pn-toast .pn-undo');
await sleep(150);
const groupedUndo = posted(from, 'undo-thread-move');
check('a move of a thread in a group shows the toast as for any row, rings its row, and its Undo undoes that move',
  !!grouped && !!member && groupedRing === member && groupedUndo.length === 1 && groupedUndo[0].move === notice.id + 210 && `${groupedUndo[0].channel}/${groupedUndo[0].thread}` === member, { grouped, member, groupedRing, groupedUndo });

// u with a group menu open, and with the group field open: the menu or
// the field takes it, and no move is undone. The pointer rests on the
// toast's words, which holds it.
await show(groups);
await show(withNotice(groups, { id: notice.id + 220, ring: member }));
const tg = await toast();
if (tg) await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(tg.box[0] + 30), y: Math.round(tg.box[1] + 16) });
await sleep(450);
await asReaderIn(`(slk.pinnedList.enter(${JSON.stringify(loose)}), true)`);
await page.key('T');
const menuOpen = await js("!!document.querySelector('.pn-menu[data-menu=\"groups\"]:not([hidden])')");
const toastBehindMenu = !!(await toast());
from = s.posts.length;
await page.key('u');
await sleep(150);
const menuU = posted(from, 'undo-thread-move').length;
await page.key('Escape');
await asReaderIn(`(slk.pinnedList.enter(${JSON.stringify(loose)}), true)`);
await page.key('T');
await page.key('k');
await page.key('Enter');
await sleep(100);
const fieldOpen = await js("(() => { const f = document.querySelector('.pn-field'); return !!f && !f.hidden && document.activeElement === f.querySelector('input'); })()");
const toastBehindField = !!(await toast());
from = s.posts.length;
await page.key('u');
await sleep(150);
const fieldU = { sent: posted(from, 'undo-thread-move').length, typed: await js("document.querySelector('.pn-field input')?.value ?? null") };
await page.key('Escape');
await away();
check('u with the group menu open, or with the group field open (typing u into it), undoes nothing while the toast with Undo shows',
  menuOpen && toastBehindMenu && menuU === 0 && fieldOpen && toastBehindField && fieldU.sent === 0 && fieldU.typed === 'u', { menuOpen, toastBehindMenu, menuU, fieldOpen, toastBehindField, fieldU });
await page.endHold();
await asReaderIn('(slk.pinnedList.leave(), document.activeElement?.blur?.(), true)');

// ---------- with the notice that slk stopped ----------
// At 760 the notice that slk stopped (stream.js) sits at the top middle,
// a refused copy's offer (copy.js) in the key line at the bottom, and the
// toast in the corner under the headers: none covers another. The notice
// is shown as stream.mjs shows it, with slk's words, and the offer with
// its own words and a text.
await page.size(760, 900);
await asReaderIn("slk.pinned.view('thread')");
await show(day);
await show(another(noticeRow, notice.id + 230, 'Settled'));
const both = await js(`(() => {
  const n = document.getElementById('stream-down');
  if (!n) return null;
  n.textContent = 'slk stopped. Until it is back, nothing you press is sent.';
  n.hidden = false;
  const o = document.querySelector('.copy-offer');
  if (o) {
    o.innerHTML = '<span class="copy-offer-why">Not copied. Click it to copy:</span><code class="copy-offer-text">https://kiosk.slack.com/archives/C12/p1765200007000100</code>';
    o.hidden = false;
  }
  const a = n.getBoundingClientRect(), t = document.getElementById('pn-toast').getBoundingClientRect(), c = o?.getBoundingClientRect();
  const hit = (x, y) => x.left < y.right && y.left < x.right && x.top < y.bottom && y.top < x.bottom;
  return { notice: [a.left, a.top, a.right, a.bottom].map(Math.round), toast: [t.left, t.top, t.right, t.bottom].map(Math.round), offer: c && [c.left, c.top, c.right, c.bottom].map(Math.round), apart: !hit(a, t) && !!c && c.height > 0 && !hit(c, t) && !hit(c, a), toastShows: !document.getElementById('pn-toast').hidden };
})()`);
await page.shot('toasts-with-slk-stopped-760.png');
await js("(() => { const n = document.getElementById('stream-down'); if (n) { n.hidden = true; n.textContent = ''; } const o = document.querySelector('.copy-offer'); if (o) { o.hidden = true; o.replaceChildren(); } return 0; })()");
await page.size(1440, 900);
check('at 760 the notice that slk stopped (top middle), a refused copy\'s offer (the key line) and the toast (top right, under the headers) cover none of each other', both?.toastShows && both.apart, both);

await holdEnded('---------- it hides nothing that matt');
// ---------- it hides nothing that matters ----------
const MATTERS = '#head button, .ts-row button, .ts-linerow button, #session button, #send, #compose .also, #stream-down, #chan-head button, .hold-banner, #pinned .pn-more, #pinned .pn-act';
const covers = () => js(`(() => {
  const t = document.getElementById('pn-toast');
  if (!t || t.hidden) return null;
  const r = t.getBoundingClientRect();
  const hits = [...document.querySelectorAll(${JSON.stringify(MATTERS)})].filter((e) => e.getClientRects().length).filter((e) => { const b = e.getBoundingClientRect(); return b.left < r.right && r.left < b.right && b.top < r.bottom && r.top < b.bottom; });
  return hits.map((e) => (e.getAttribute('aria-label') || e.textContent.trim().slice(0, 20) || e.id || e.className));
})()`);
const layouts = [];
for (const [name, w, panel, view, part = day] of [['thread-view', 1440, '', 'thread'], ['session-panel', 1440, 'asks', 'thread'], ['session-panel', 1100, 'asks', 'thread'], ['settled', 1440, 'settled', 'thread'], ['settled', 760, 'settled', 'thread'], ['slack-view', 1440, '', 'slack'], ['narrow', 760, 'asks', 'thread'], ['narrow-slack', 760, '', 'slack'], ['groups', 1440, '', 'thread', groups], ['groups-narrow', 760, '', 'thread', groups], ['groups-narrow-slack', 760, '', 'slack', groups]]) {
  state.panel = panel;
  s.push('head', 'thread', 'box', 'thread-state', 'session');
  await page.size(w, 900);
  await asReaderIn(`slk.pinned.view(${JSON.stringify(view)})`);
  await sleep(250);
  await holdEnded(`before the ${name} shot`);
  await clearSaid();
  await show(part);
  await show(withNotice(part, { id: notice.id + 100 + layouts.length }));
  // A group header's "…" and a row's buttons show on its hover: the
  // pointer rests on the topmost group's header.
  if (part === groups) {
    const g = await js("(() => { const h = document.querySelector('#pinned .pn-ghead'); if (!h?.getClientRects().length) return null; const r = h.getBoundingClientRect(); return [Math.round(r.left + 20), Math.round(r.top + 10)]; })()");
    if (g) await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: g[0], y: g[1] });
    await sleep(80);
  } else await away();
  const c = await covers();
  const t = await toast();
  layouts.push({ name, w, covers: c, box: t?.box.map(Math.round) });
  await page.shot(`toasts-${name}-${w}.png`);
}
await page.size(1440, 900);
check('in the thread view, beside the Claude Code panel (at 1440 and 1100), on a settled thread (its Un-settle under the header), in the Slack view, at 760, and with thread groups (1440, 760, the Slack view at 760), the toast covers none of the header\'s controls, the panel\'s, the line\'s Un-settle, the box\'s Send, nor a group header\'s "…" or a row\'s buttons',
  layouts.every((l) => Array.isArray(l.covers) && !l.covers.length && l.box[2] <= l.w - 8), layouts);

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
