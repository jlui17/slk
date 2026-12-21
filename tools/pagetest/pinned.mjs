// The pinned threads' sidebar (pinned.js, pinned.css), drawn from the
// parts slk renders (fixture/pinned, written by internal/ui's
// TestPinnedSidebarFixtures): the script draws the rows in slk's order
// with slk's words, and the ranks show without colour; one shelf is
// open at a time, at most min(236px, 30vh); a folded shelf shows only
// the open thread's row; the notice is a toast over no row and rings its row;
// [ and ] skip folded shelves; the menus stay inside the right edge; a
// press holds the part; the keyboard stays on its thread when rows move,
// and nothing takes the cursor from a box. Every state of the design is
// shot at 1440, 1100 and 760. The frame is born in the Slack view, so
// the sidebar shows from the first paint and moves no keyboard, cursor
// or selection. The slk look draws none of it. Run on
// lib.mjs's stub with fixture/merged/thread and headless Chrome; every
// name is invented.
//
//   node tools/pagetest/pinned.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import path from 'node:path';
import { lookOf, stub, browser, check, done, sleep, esc, fixture } from './lib.mjs';

const base = (n) => {
  const f = path.join(fixture('merged', 'thread'), `${n}.html`);
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
};
const fx = (n) => fs.readFileSync(fixture('pinned', n), 'utf8');
// keysOf is the threads' keys of a part, in its order.
const keysOf = (html) => [...html.matchAll(/<div class="pn-row pn-stop" role="button" data-key="([^"]+)"/g)].map((m) => m[1]);

// slk draws a day of pinned threads from the start.
const state = { pinned: fx('day.html'), outcomes: [], answer: {} };
const parts = {
  ...Object.fromEntries(['head', 'thread', 'box', 'list', 'channel-head', 'channel', 'channel-box'].map((n) => [n, () => base(n)])),
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>',
  pinned: () => state.pinned,
};
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
    const [st, why] = state.answer[b.type] || ['done', ''];
    state.outcomes.push([b.id, st, why]);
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
// show has slk send the part of fixture name, and waits for it.
const show = async (name, html = fx(name)) => {
  state.pinned = html;
  s.push('pinned');
  const want = JSON.stringify(keysOf(html));
  const ok = await until(async () => JSON.stringify(await pageKeys()) === want && (await js(`document.querySelector('#pinned .pn')?.dataset.open === ${JSON.stringify(html.match(/data-open="([^"]*)"/)?.[1] ?? '')}`)));
  await sleep(60);
  return ok;
};
const posted = (from, type) => s.posts.slice(from).filter((p) => !type || p.type === type);
const pinnedTypes = ['unpin-thread', 'settle-thread', 'unsettle-thread', 'snooze-thread', 'wake-thread', 'open-pinned-thread', 'undo-thread-move'];
const where = () => js(`({ view: document.getElementById('frame').dataset.view ?? null, inSide: slk.pinnedList.active(), at: slk.rows.lists.find((l) => l.name === 'pinned').key(), col: slk.col.id, list: slk.list.active(), title: document.title, shown: getComputedStyle(document.getElementById('pinned')).display !== 'none' })`);
const enterFromList = async () => {
  await page.asReader('(slk.list.enter(), true)');
  await page.key('h');
  await sleep(80);
};
const leaveAll = async () => {
  for (let i = 0; i < 3; i++) await page.key('Escape');
  await page.asReader("(slk.pinnedList.leave(), slk.list.leave(), slk.pinned.view('slack'), document.activeElement?.blur?.(), true)");
  await sleep(80);
};
// Under 900 px the Slack view gives the sidebar's room to the channel
// list until the keyboard comes in, so a 760 shot of a state in the
// Slack view with the keyboard elsewhere is the thread view's.
const shotAll = async (name, widths = [1440, 1100, 760]) => {
  for (const w of widths) {
    await page.size(w, 900);
    await sleep(120);
    const lent = await js("getComputedStyle(document.getElementById('pinned')).display === 'none' && frameEl.dataset.view === 'slack'");
    if (lent) {
      await page.asReader("slk.pinned.view('thread')");
      await sleep(120);
    }
    await page.shot(`pinned-${name}-${w}.png`);
    if (lent) await page.asReader("slk.pinned.view('slack')");
  }
  await page.size(1440, 900);
};

// ---------- at load ----------
// The frame is born in the Slack view (index.html): its first state
// moves no keyboard, no cursor and no selection. keyboardAt is where they
// are; atLoad is where they are right after load on the build before the
// frame had a first view (50e316c6), with this stub, at every width and
// in both looks: the thread's column, nothing selected, the cursor on
// the page, neither list holding the keyboard.
const keyboardAt = () => js(`(() => { const a = document.activeElement; return { col: slk.col.id, sel: slk.selected()?.id || '', cursor: a === document.body ? 'body' : a.tagName + '#' + a.id, list: slk.list.active(), pinned: slk.pinnedList.active() }; })()`);
const atLoad = { col: 'thread', sel: '', cursor: 'body', list: false, pinned: false };
const loaded = async () => {
  await page.open(s.url);
  await until(() => js("!!document.querySelector('#pinned .pn-row') && !!document.querySelector('#thread article.msg')"));
  await sleep(300);
};
const loadedAt = {};
for (const w of look === 't3' ? [1440, 1100, 760] : [1440]) {
  await page.size(w, 900);
  await loaded();
  loadedAt[w] = { ...(await where()), keyboard: await keyboardAt() };
  if (look === 't3') await page.shot(`pinned-at-load-${w}.png`);
}
await page.size(1440, 900);
// P1.5: the sidebar shows at every width (spec 8): under 900 px it is
// 200 px beside one column, the keyboard's. P1.4 gave its room to the
// channel list there.
const bornRight = Object.entries(loadedAt).every(([w, l]) => l.view === 'slack' && l.shown === (look === 't3') && JSON.stringify(l.keyboard) === JSON.stringify(atLoad));
check(`${look}: the frame is born in the Slack view${look === 't3' ? ', the sidebar shows from the first paint at every width' : ' and draws no sidebar'}, and the keyboard, the cursor and the selection are where they were before (at ${Object.keys(loadedAt).join(', ')})`, bornRight, { loadedAt, atLoad });

if (look !== 't3') {
  // ---------- the slk look: nothing of the sidebar ----------
  await enterFromList();
  const w = await where();
  check('slk: with slk drawing the pinned part, the sidebar takes no room and h at the list\'s edge does not reach it', !w.shown && !w.inSide, w);
  // Ctrl+E to the t3 look: the sidebar shows, and nothing else moves.
  await leaveAll();
  await loaded();
  const was = await keyboardAt();
  await page.key('e', { ctrl: true });
  await sleep(300);
  const switched = { look: (await lookOf(page)).look, ...(await where()), keyboard: await keyboardAt() };
  check('slk, then Ctrl+E: in the t3 look the sidebar shows in the Slack view, and the keyboard, the cursor and the selection stay', switched.look === 't3' && switched.view === 'slack' && switched.shown && JSON.stringify(switched.keyboard) === JSON.stringify(was) && JSON.stringify(was) === JSON.stringify(atLoad), { was, switched });
  await page.key('e', { ctrl: true });
  check('no script errors', !page.scriptErrors().length, page.scriptErrors());
  done();
}

// ---------- t3: the part, before the reader goes there ----------
const day = fx('day.html');
check('the fixtures are slk\'s: day.html has rows', keysOf(day).length === 27, keysOf(day).length);
await show('day.html');

// Every rule of the page's stylesheets that gives the pointer cursor, at
// any depth (inside @media, or nested in another rule as pinned.css,
// picker.css and threadstate.css nest theirs), is a control to the
// page's press judge (page.js readControlRules): counted here by file
// with a walk of its own, against the rules readControlRules took.
const pointerRules = await js(`(() => {
  const per = {};
  const walk = (rules, file) => {
    for (const r of rules) {
      if (r.style?.cursor === 'pointer' && !(r instanceof CSSStyleRule && r.selectorText.split(',').every((s) => s.includes('::')))) per[file] = (per[file] || 0) + 1;
      if (r.cssRules) walk(r.cssRules, file);
    }
  };
  for (const sheet of document.styleSheets) {
    try { walk(sheet.cssRules, (sheet.href || '').split('/').pop()); } catch {}
  }
  const taken = {};
  for (const c of slk.controlRules || []) taken[c.file] = (taken[c.file] || 0) + 1;
  return { missed: Object.entries(per).filter(([f, n]) => (taken[f] || 0) < n).map(([f, n]) => \`\${f}: \${taken[f] || 0} of \${n}\`), files: Object.keys(per).length };
})()`);
check('every pointer-cursor rule of every stylesheet, nested or not, is a control to the press judge', pointerRules.files > 10 && !pointerRules.missed.length, pointerRules);
check('a sidebar row is a control to the press judge', await js("!!slk.acting(document.querySelector('#pinned .pn-list .pn-row .ttl'))"), null);

// The reader's h at the channel list's left edge goes into the sidebar,
// in the Slack view, onto the open thread's row.
await enterFromList();
const inSide = await where();
const openKey = day.match(/data-open="([^"]*)"/)[1];
check('h at the channel list\'s left edge takes the keyboard into the sidebar, in the Slack view, on the open thread\'s row',
  inSide.view === 'slack' && inSide.inSide && !inSide.list && inSide.at === openKey && inSide.shown, { inSide, openKey });
check('the tab\'s title is slk\'s for the Slack view', inSide.title === day.match(/data-title-slack="([^"]*)"/)[1], inSide.title);
// P1.5: n opens the picker from the sidebar too, and its key line says so.
const sideLine = await js("[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))");
check('the sidebar\'s key line names n New thread', sideLine.includes('n New thread'), sideLine);

// P1.5: under 900 px the Slack view shows the 200 px sidebar and one
// column, the keyboard's (spec 8), where P1.4 gave the sidebar's room to
// the channel list. h at the list's left edge moves the keyboard into
// the sidebar, which was there all along, and the list keeps the column;
// l takes it back to the list, Esc to the conversation's column.
await leaveAll();
await page.size(760, 900);
await sleep(150);
const sides = async () => ({ ...(await where()), pinnedW: await js("document.getElementById('pinned').getBoundingClientRect().width"), listW: await js("document.getElementById('list').getBoundingClientRect().width"), colW: await js("document.querySelector('.cols').getBoundingClientRect().width") });
const narrowRest = await sides();
await enterFromList();
const narrowIn = await sides();
await page.shot('pinned-narrow-slack-sidebar-in-760.png');
await page.key('l');
const narrowBack = await sides();
await page.key('h');
await page.key('Escape');
const narrowOut = await sides();
check('under 900 px in the Slack view the 200 px sidebar shows beside one column, the keyboard\'s; h at the list\'s edge moves into the sidebar, onto the open row; l goes back to the list, Esc to the column',
  narrowRest.shown && narrowRest.pinnedW === 200 && narrowRest.listW === 0 && narrowRest.colW === 560
  && narrowIn.shown && narrowIn.inSide && narrowIn.at === openKey && narrowIn.pinnedW === 200
  && narrowBack.list && narrowBack.shown && narrowBack.listW === 560 && narrowBack.colW === 0
  && !narrowOut.inSide && !narrowOut.list && narrowOut.shown && narrowOut.listW === 0 && narrowOut.colW === 560,
  { narrowRest, narrowIn, narrowBack, narrowOut });
await leaveAll();
await page.size(1440, 900);
await sleep(150);
await enterFromList();

// ---------- slk decides, the script draws ----------
check('the rows are in slk\'s order, every one of them', JSON.stringify(await pageKeys()) === JSON.stringify(keysOf(day)), { page: await pageKeys(), slk: keysOf(day) });
const texts = await js(`(() => {
  const t = document.createElement('template');
  t.innerHTML = ${JSON.stringify(day)};
  const words = (root) => [...root.querySelectorAll('.pn-row')].map((r) => [r.querySelector('.st').textContent, r.querySelector('.ttl').textContent, r.querySelector('.why')?.textContent || '']);
  return { page: words(document.getElementById('pinned')), slk: words(t.content) };
})()`);
check('each row\'s word, title and third line are slk\'s', JSON.stringify(texts.page) === JSON.stringify(texts.slk), texts);

// The ranks show without colour: weight, size and ground.
const ranks = await js(`(() => {
  const one = (sel) => { const r = document.querySelector('#pinned .pn-list ' + sel); if (!r) return null; const t = getComputedStyle(r.querySelector('.ttl')); return { weight: Number(t.fontWeight), size: parseFloat(t.fontSize), ground: getComputedStyle(r).backgroundColor, shape: !!r.querySelector('.st svg, .pn-chip') }; };
  const shelf = document.querySelector('#pinned .pn-shelf .pn-row'); const st = shelf && getComputedStyle(shelf.querySelector('.ttl'));
  return { needs: one('.pn-row[data-rank="needs"]:not([aria-current])'), news: one('.pn-row[data-rank="news"]'), quiet: one('.pn-row[data-rank="quiet"]'), shelf: st && { weight: Number(st.fontWeight), size: parseFloat(st.fontSize) }, side: getComputedStyle(document.getElementById('pinned')).backgroundColor };
})()`);
check('the row that needs the user is bold, on a ground of its own, with a shape beside its word; one with news is bold; a quiet one is regular; a shelf\'s is smaller',
  ranks.needs?.weight >= 650 && ranks.needs.ground !== ranks.side && ranks.needs.ground !== 'rgba(0, 0, 0, 0)' && ranks.needs.shape
  && ranks.news?.weight >= 650 && ranks.quiet?.weight <= 400 && ranks.shelf?.size < ranks.quiet.size, ranks);
await shotAll('day');

// ---------- the keyboard in the sidebar ----------
await page.key('g');
await page.key('g');
const first = (await where()).at;
await page.key('j');
const second = (await where()).at;
await page.key('G');
const last = (await where()).at;
check('g g, j and G move the keyboard over the nav rows, the rows and the shelf headers', first === 'nav:new' && second === 'nav:jump' && last === 'shelf:settled', { first, second, last });

// ---------- shelves ----------
const shelfState = () => js(`[...document.querySelectorAll('#pinned .pn-shelf')].map((s) => { const r = s.querySelector('.pn-srows'); return { shelf: s.dataset.shelf, open: s.classList.contains('open'), rows: [...s.querySelectorAll('.pn-row')].filter((x) => x.getClientRects().length).length, height: r.getBoundingClientRect().height, scrolls: r.scrollHeight > r.clientHeight + 1 }; })`);
await page.click('#pinned .pn-shelf[data-shelf="working"] .pn-shead');
const working = await shelfState();
await shotAll('shelf-working');
await page.click('#pinned .pn-shelf[data-shelf="snoozed"] .pn-shead');
const snoozed = await shelfState();
await shotAll('shelf-snoozed');
await page.click('#pinned .pn-shelf[data-shelf="settled"] .pn-shead');
const settled = await shelfState();
const cap = await js('Math.min(236, innerHeight * 0.3)');
await shotAll('shelf-settled');
check('one shelf is open at a time', working.filter((x) => x.open).map((x) => x.shelf).join() === 'working' && snoozed.filter((x) => x.open).map((x) => x.shelf).join() === 'snoozed' && settled.filter((x) => x.open).map((x) => x.shelf).join() === 'settled', { working, snoozed, settled });
const st = settled.find((x) => x.shelf === 'settled');
check('an open shelf is at most min(236px, 30vh) and scrolls inside; Settled shows ten rows', st.height <= cap + 1 && st.scrolls && st.rows === 10, { st, cap });
await page.click('#pinned .pn-shelf[data-shelf="settled"] .pn-showmore:not([hidden])', { scroll: true });
const more = (await shelfState()).find((x) => x.shelf === 'settled');
check('"Show 2 more" shows the rest of Settled', more.rows === 12, more);
await page.size(1440, 600);
const short = (await shelfState()).find((x) => x.shelf === 'settled');
const listH = await js("document.querySelector('#pinned .pn-list').getBoundingClientRect().height");
check('in a short window the open shelf takes at most 30vh and the list keeps the rest', short.height <= 180 + 1 && listH > 100, { short, listH });
await page.size(1440, 900);
await page.click('#pinned .pn-shelf[data-shelf="settled"] .pn-shead');

// A folded shelf shows the open thread's row, and only that row.
await show('day-open-shelf.html');
const folded = await shelfState();
const openShown = await js("[...document.querySelectorAll('#pinned .pn-shelf[data-shelf=\"snoozed\"] .pn-row')].filter((r) => r.getClientRects().length).map((r) => r.getAttribute('aria-current'))");
check('a folded shelf shows only the open thread\'s row', folded.every((x) => !x.open) && JSON.stringify(openShown) === '["true"]' && folded.find((x) => x.shelf === 'working').rows === 0, { folded, openShown });
await shotAll('open-in-folded-shelf');

// ---------- the notice ----------
await show('day.html');
await show('notice-row.html');
const notice = await js(`(() => {
  const n = document.getElementById('pn-toast'); const nr = n.getBoundingClientRect();
  const list = document.querySelector('#pinned .pn-list').getBoundingClientRect();
  const over = [...document.querySelectorAll('#pinned .pn-list .pn-row')].filter((r) => { const b = r.getBoundingClientRect(); const top = Math.max(b.top, list.top), bottom = Math.min(b.bottom, list.bottom); return bottom > top && bottom > nr.top && top < nr.bottom && b.right > nr.left && b.left < nr.right; }).length;
  return { shows: !n.hidden && nr.height > 0, over, sidebarRight: document.getElementById('pinned').getBoundingClientRect().right, left: nr.left, ring: document.querySelector('#pinned .pn-ring')?.dataset.key || '', undo: !!n.querySelector('.pn-undo'), wants: n.dataset.ring };
})()`);
check('a new notice shows as a toast, out of the sidebar and over no row, with Undo, and rings its row', notice.shows && notice.over === 0 && notice.sidebarRight <= notice.left && notice.undo && notice.ring === notice.wants, notice);
// Two lines: what happened in the strong ink, over the thread's title,
// muted (not the strong ink, a lighter weight; contrast.jsonl keeps it
// readable). slk's words are never cut; the title wraps to two lines at
// most and is cut only past them (followpage.mjs measures the wrap at
// every width).
const lines = await js(`(() => {
  const n = document.getElementById('pn-toast'), b = n.querySelector('.t b'), tt = n.querySelector('.t .tt');
  const ink = (v) => { const p = document.createElement('i'); p.style.color = 'var(' + v + ')'; n.append(p); const c = getComputedStyle(p).color; p.remove(); return c; };
  const two = (el) => el.getBoundingClientRect().height <= 2 * parseFloat(getComputedStyle(el).lineHeight) + 0.5 && getComputedStyle(el).webkitLineClamp === '2';
  const row = document.querySelector('#pinned .pn-row[data-key="' + n.dataset.ring + '"]');
  return { what: b.textContent, title: tt.textContent, rowTitle: row?.title, whatInk: getComputedStyle(b).color === ink('--ink-bold'), titleInk: getComputedStyle(tt).color !== ink('--ink-bold') && +getComputedStyle(tt).fontWeight < +getComputedStyle(b).fontWeight,
    whatWhole: getComputedStyle(b).webkitLineClamp === 'none', titleTwo: two(tt), shown: b.scrollHeight <= b.clientHeight + 1 && tt.scrollHeight <= tt.clientHeight + 1 };
})()`);
check('the notice says what happened in the strong ink, never cut, over the thread\'s title, muted, on two lines at most, here shown whole', lines.what === 'Back in your list' && lines.title === lines.rowTitle && lines.whatInk && lines.titleInk && lines.whatWhole && lines.titleTwo && lines.shown, lines);
await shotAll('notice-row');
await show('notice-shelf.html');
const shelfRing = await js("document.querySelector('#pinned .pn-ring')?.dataset.key || ''");
check('a notice about a row in a folded shelf rings the shelf\'s header', shelfRing === 'shelf:settled', shelfRing);
await shotAll('notice-shelf', [1440, 1100, 760]);
let from = s.posts.length;
await page.click('#pn-toast .pn-undo');
await sleep(150);
const undoPost = posted(from, 'undo-thread-move')[0];
const ring = fx('notice-shelf.html').match(/data-ring="C(\d+)\/([^"]+)"/);
check('Undo names the move and its thread', undoPost && undoPost.move === 7 && undoPost.channel === `C${ring[1]}` && undoPost.thread === ring[2], undoPost);
// Off the toast: the pointer on it holds it.
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 700, y: 500 });
await show('notice-row.html');
const goneFrom = Date.now();
const gone = await until(() => js("document.getElementById('pn-toast').hidden"), 7000);
check('the notice\'s toast goes after 5 seconds', gone && Date.now() - goneFrom >= 4000, Date.now() - goneFrom);
// A notice slk already showed when the page loaded is an old one.
await page.open(s.url);
await until(() => js("!!document.querySelector('#pinned .pn')"));
check('a notice there when the page loads does not show', await js("!!document.getElementById('pn-toast')?.hidden"), null);

// ---------- [ and ], opening ----------
await show('day.html');
await enterFromList();
const visibleKeys = () => js("[...document.querySelectorAll('#pinned .pn-row')].filter((r) => r.getClientRects().length).map((r) => r.dataset.key)");
const vis = await visibleKeys();
from = s.posts.length;
await page.key(']');
await sleep(200);
const next = posted(from, 'open-pinned-thread')[0];
const afterNext = await where();
check('] opens the thread after the open one; in the sidebar the keyboard goes along, and the thread view shows',
  next && `${next.channel}/${next.thread}` === vis[vis.indexOf(openKey) + 1] && afterNext.at === vis[vis.indexOf(openKey) + 1] && afterNext.inSide && afterNext.view === 'thread', { next, vis, afterNext });
await shotAll('thread-view-sidebar-keys', [1440, 760]);
await show('day-none-open.html');
from = s.posts.length;
await page.key('[');
await sleep(200);
const prev = posted(from, 'open-pinned-thread')[0];
const shelfKeys = keysOf(day).filter((k) => fx('day.html').indexOf(`data-key="${k}"`) > fx('day.html').indexOf('pn-foot'));
check('[ with no thread open opens the last row that shows: folded shelves\' rows are skipped', prev && `${prev.channel}/${prev.thread}` === (await visibleKeys()).at(-1) && !shelfKeys.includes(`${prev.channel}/${prev.thread}`), { prev, shelfKeys: shelfKeys.length });

// ---------- the list's scroll ----------
// The list scrolls only to bring a row into view, by the smallest move;
// scrolled from its top, it draws a hairline under the "Pinned" label.
const listAt = () => js(`(() => {
  const l = document.querySelector('#pinned .pn-list'), b = l.getBoundingClientRect();
  const rows = [...l.querySelectorAll('.pn-row')].filter((r) => r.getClientRects().length).map((r) => { const x = r.getBoundingClientRect(); return { key: r.dataset.key, top: x.top - b.top, bottom: x.bottom - b.bottom }; });
  return { top: l.scrollTop, hair: l.classList.contains('scrolled') && getComputedStyle(l, '::before').backgroundColor !== 'rgba(0, 0, 0, 0)', rows };
})()`);
const scrollList = (y) => js(`(() => { const l = document.querySelector('#pinned .pn-list'); l.scrollTop = ${y}; l.dispatchEvent(new Event('scroll')); return l.scrollTop; })()`);
await show('day.html');
await leaveAll();
await scrollList(0);
const flat = await listAt();
const inView = flat.rows.filter((r) => r.top >= 0 && r.bottom <= 0).map((r) => r.key);
const outside = flat.rows.find((r) => r.bottom > 0);
// slk opens another thread whose row shows, then the reader walks the
// rows that show and opens one: the list does not move.
await show('', day.replace(/data-open="[^"]*"/, `data-open="${inView.at(-1)}"`));
const afterSlkOpens = (await listAt()).top;
await enterFromList();
const walked = [];
for (const _ of inView) {
  await page.key('k');
  walked.push((await listAt()).top);
}
await page.key('Enter');
await sleep(250);
const afterEnter = await listAt();
check('a row that is in view does not scroll the list', inView.length > 2 && afterSlkOpens === 0 && walked.every((t) => t === 0) && afterEnter.top === 0 && !afterEnter.hair, { inView, afterSlkOpens, walked, afterEnter: afterEnter.top });
// A row cut at the bottom comes into view by exactly what was cut.
await show('day.html');
await enterFromList();
await page.asReader(`(slk.pinnedList.enter(${JSON.stringify(outside.key)}), true)`);
const shown1 = await listAt();
const row1 = shown1.rows.find((r) => r.key === outside.key);
check('a row outside the list comes into view by the smallest move, and the scrolled list draws a hairline under its label', outside && Math.abs(shown1.top - outside.bottom) < 1 && Math.abs(row1.bottom) < 1 && shown1.hair, { outside, top: shown1.top, row1, hair: shown1.hair });
await shotAll('list-scrolled');
await leaveAll();
await scrollList(0);
check('back at its top, the list draws no hairline', !(await listAt()).hair, null);

// Enter opens the row's thread; the keyboard goes to the thread.
await show('day.html');
await leaveAll();
await enterFromList();
await page.key('j');
const target = (await where()).at;
from = s.posts.length;
await page.key('Enter');
await sleep(250);
const opened = posted(from, 'open-pinned-thread')[0];
const afterOpen = await where();
check('Enter on a row opens its thread; slk done, the thread view shows and the keyboard goes to the thread',
  opened && `${opened.channel}/${opened.thread}` === target && afterOpen.view === 'thread' && !afterOpen.inSide && afterOpen.col === 'thread', { target, opened, afterOpen });
await shotAll('thread-view');
// From the thread, ] opens the next one; the keyboard stays on the thread.
from = s.posts.length;
await page.key(']');
await sleep(200);
const fromThread = await where();
check('] from the thread opens the next pinned thread, and the keyboard stays in the thread', posted(from, 'open-pinned-thread').length === 1 && !fromThread.inSide && fromThread.col === 'thread', fromThread);
// h from the thread goes to the sidebar; Esc comes back.
await page.key('h');
const hIn = await where();
await page.key('Escape');
const escOut = await where();
check('h from the thread goes to the sidebar, and Esc there back to the thread', hIn.inSide && !escOut.inSide && escOut.col === 'thread', { hIn, escOut });

// ---------- the menus ----------
await leaveAll();
await enterFromList();
await page.key('g');
await page.key('g');
for (let i = 0; i < 3; i++) await page.key('j');
const firstRow = (await where()).at;
const menuBox = (name) => js(`(() => { const m = document.querySelector('.pn-menu[data-menu="${name}"]'); if (!m || m.hidden) return null; const r = m.getBoundingClientRect(); return { right: r.right, left: r.left, top: r.top, bottom: r.bottom, w: innerWidth, h: innerHeight, items: [...m.querySelectorAll('.pn-si, .pn-ri')].map((i) => i.textContent), at: m.querySelector('.at')?.textContent || '' }; })()`);
await page.click('#pinned .pn-row.at .pn-more');
const rowMenu = await menuBox('row');
check('the "…" opens the row\'s menu, inside the right edge, its items slk\'s with the sidebar\'s keys',
  rowMenu && rowMenu.right <= rowMenu.w - 8 && rowMenu.items.join('|') === 'Snooze…w|Settlee|Add to group…T|Unpinf' && firstRow === keysOf(day)[0], { rowMenu, firstRow });
await shotAll('row-menu');
await page.key('w');
const snoozeMenu = await menuBox('snooze');
const slkItems = [...day.matchAll(/<div class="pn-si" role="menuitem" data-until="([^"]+)">.*?<span class="nm">([^<]+)<\/span>(?:<span class="r">([^<]+)<\/span>)?<\/div>/g)].map((m) => m[2] + (m[3] || ''));
check('w in the row menu opens Snooze until, with slk\'s items and times, inside the right edge',
  snoozeMenu && !(await menuBox('row')) && snoozeMenu.right <= snoozeMenu.w - 8 && snoozeMenu.items.join('|') === slkItems.join('|'), { snoozeMenu, slkItems });
await shotAll('snooze-menu');
from = s.posts.length;
await page.key('j');
await page.key('Enter');
await sleep(150);
const snoozed1 = posted(from, 'snooze-thread')[0];
check('Enter snoozes until the item named, for the menu\'s row', snoozed1 && snoozed1.until === '3h' && `${snoozed1.channel}/${snoozed1.thread}` === firstRow && !(await menuBox('snooze')), snoozed1);
// At 760, both menus stay inside the window.
await page.size(760, 900);
await sleep(150);
await page.key('w');
const narrow = await menuBox('snooze');
await page.key('Escape');
check('at 760 the snooze menu is inside the right edge', narrow && narrow.right <= narrow.w - 8 && narrow.left >= 8, narrow);
await shotAll('keys-in-sidebar', [760]);
await page.size(1440, 900);
await sleep(150);

// A refusal says why in the key line.
state.answer['settle-thread'] = ['refused', 'That thread is not pinned, so nothing was done.'];
await page.key('e');
const toast = await until(() => js("[...document.querySelectorAll('#keyline .toast:not([hidden])')].some((t) => t.textContent.includes('not pinned'))"));
check('a move slk refuses says why in the key line', toast, null);
delete state.answer['settle-thread'];

// ---------- calm under change ----------
await leaveAll();
await show('day.html');
await enterFromList();
for (let i = 0; i < 2; i++) await page.key('j');
const kbWas = (await where()).at;
// slk moves the rows: the list reversed.
const reversed = await js(`(() => {
  const t = document.createElement('template');
  t.innerHTML = ${JSON.stringify(day)};
  const list = t.content.querySelector('.pn-list');
  for (const r of [...list.querySelectorAll(':scope > .pn-row')].reverse()) list.append(r);
  return t.innerHTML;
})()`);
await show('', reversed);
const kbNow = await where();
const kbIndex = await js("[...document.querySelectorAll('#pinned .pn-row')].findIndex((r) => r.classList.contains('at'))");
check('rows that move keep the keyboard on the thread it was on, not on its place', kbNow.at === kbWas && (await js(`[...document.querySelectorAll('#pinned .pn-row.at')].map((r) => r.dataset.key).join()`)) === kbWas, { kbWas, kbNow, kbIndex });

// slk's part draws when it comes, keyed: a redraw that leaves the
// pressed row as it was keeps its element, and the click lands on it; a
// redraw that changes the pressed row is refused by the page's press
// judge (page.js), and the click sends nothing.
// retitled is day.html with row i's title changed, as slk would draw it,
// and with reranked its rank too: a title alone changes the row's text in
// place (pintitles.mjs), a rank is another meaning.
const retitled = (i, reranked = false) => js(`(() => {
  const t = document.createElement('template');
  t.innerHTML = ${JSON.stringify(day)};
  const r = t.content.querySelectorAll('.pn-list .pn-row')[${i}];
  r.querySelector('.ttl').textContent = 'Renamed while pressed';
  if (${reranked}) r.dataset.rank = r.dataset.rank === 'needs' ? 'quiet' : 'needs';
  return t.innerHTML;
})()`);
// pressDuring presses row 4, has slk send html while the button is down,
// and releases: what the page showed while pressed, and what it sent.
const pressDuring = async (html) => {
  await show('day.html');
  const pt = await js("(() => { const r = [...document.querySelectorAll('#pinned .pn-list .pn-row')][4].getBoundingClientRect(); return [r.left + r.width / 2, r.top + 10]; })()");
  const pressedKey = (await pageKeys())[4];
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt[0], y: pt[1] });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt[0], y: pt[1], button: 'left', clickCount: 1 });
  state.pinned = html;
  s.push('pinned');
  await sleep(400);
  const shown = await js("[...document.querySelectorAll('#pinned .pn-row .ttl')].some((e) => e.textContent === 'Renamed while pressed')");
  const from = s.posts.length;
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt[0], y: pt[1], button: 'left', clickCount: 1 });
  await sleep(300);
  return { shown, pressedKey, clicked: posted(from, 'open-pinned-thread') };
};
const other = await pressDuring(await retitled(0));
check('slk drawing the sidebar during a press shows at once; a row it left as it was keeps the press, and the click opens that row\'s thread',
  other.shown && other.clicked.length === 1 && `${other.clicked[0].channel}/${other.clicked[0].thread}` === other.pressedKey, other);
await page.endHold();
const same = await pressDuring(await retitled(4, true));
check('slk drawing the pressed row anew with another rank during the press: the click sends nothing', same.shown && same.clicked.length === 0, same);
await page.endHold();

// The still rule (page.js): the pointer rests on row 4, slk reverses the
// rows, and a click soon after the new order shows is refused, as on
// any control that moved under the pointer; one after the still time
// opens the row now under the pointer.
const stillClick = async (ms) => {
  await show('day.html');
  await page.endHold();
  const pt = await js("(() => { const r = [...document.querySelectorAll('#pinned .pn-list .pn-row')][4].getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + 10)]; })()");
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt[0], y: pt[1] });
  await sleep(600);
  await js("(document.querySelectorAll('#keyline .toast').forEach((t) => (t.hidden = true)), 0)");
  // The page notes the frame the new order is in, with what the press
  // judge says of the point then, and the time his press comes.
  await js(`(() => {
    window.__press = 0;
    addEventListener('pointerdown', (e) => (window.__press = e.timeStamp), { capture: true, once: true });
    window.__order = new Promise((done) => {
      const tick = () => {
        const first = document.querySelector('#pinned .pn-list .pn-row')?.dataset.key;
        if (first !== ${JSON.stringify(keysOf(reversed)[0])}) return requestAnimationFrame(tick);
        done({ at: performance.now(), waits: slk.clickWaits(${pt[0]}, ${pt[1]}), under: document.elementFromPoint(${pt[0]}, ${pt[1]})?.closest('.pn-row')?.dataset.key || '' });
      };
      tick();
    });
    return 0;
  })()`);
  state.pinned = reversed;
  s.push('pinned');
  const { at, waits, under } = await js('window.__order');
  await sleep(ms);
  const from = s.posts.length;
  // One inside the still time is sent at once, not after it as a reader
  // who looks first (lib.mjs): the cell judges it.
  if (ms < 400) page.refusedPress('a click inside the still time after slk reordered the sidebar');
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt[0], y: pt[1], button: 'left', clickCount: 1 });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt[0], y: pt[1], button: 'left', clickCount: 1 });
  await sleep(300);
  const after = Math.round((await js('window.__press')) - at);
  const toast = await js("[...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.textContent).join('|')");
  const opened = posted(from, 'open-pinned-thread').map((p) => `${p.channel}/${p.thread}`);
  await page.endHold();
  return { ms, after, waits, under, opened, toast };
};
for (const ms of [30, 120]) {
  const r = await stillClick(ms);
  // A press later than the still time (a loaded machine) proves nothing.
  check(`slk reordering the sidebar under a resting pointer: a click about ${ms} ms after the new order shows is refused (the still time) and sends nothing`, r.waits > 300 && r.after < 380 && !r.opened.length && /The page moved/.test(r.toast), r);
}
const late = await stillClick(600);
check('a click 600 ms after the new order shows opens the row now under the pointer', late.opened.length === 1 && late.opened[0] === late.under, late);

// A switch of the look hides the sidebar (the slk look draws none) and
// the next shows it again in place: Ctrl+E, Ctrl+E, and a click soon
// after on the row under a resting pointer is refused; one after the
// still time opens it.
const lookClick = async (ms) => {
  await show('day.html');
  await page.endHold();
  const pt = await js("(() => { const r = [...document.querySelectorAll('#pinned .pn-list .pn-row')][4].getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + 10)]; })()");
  const under = (await pageKeys())[4];
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt[0], y: pt[1] });
  await page.seen();
  await page.untilClickActs(pt);
  await js("(() => { window.__lookAt = 0; window.__press = 0; addEventListener('keydown', (e) => e.ctrlKey && e.key.toLowerCase() === 'e' && (window.__lookAt = e.timeStamp), true); addEventListener('pointerdown', (e) => (window.__press = e.timeStamp), { capture: true, once: true }); document.querySelectorAll('#keyline .toast').forEach((t) => (t.hidden = true)); return 0; })()");
  await page.key('e', { ctrl: true });
  const hidden = await js("!document.querySelector('#pinned .pn-list .pn-row')?.getClientRects().length");
  await page.key('e', { ctrl: true });
  await sleep(ms);
  const from = s.posts.length;
  if (ms < 400) page.refusedPress('a click inside the still time after the look switched back');
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt[0], y: pt[1], button: 'left', clickCount: 1 });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt[0], y: pt[1], button: 'left', clickCount: 1 });
  await sleep(300);
  const after = Math.round((await js('window.__press - window.__lookAt')));
  const toast = await js("[...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.textContent).join('|')");
  const opened = posted(from, 'open-pinned-thread').map((p) => `${p.channel}/${p.thread}`);
  const look = await js('document.documentElement.dataset.look');
  await page.endHold();
  return { ms, after, hidden, look, under, opened, toast };
};
for (const ms of [100, 250]) {
  const r = await lookClick(ms);
  check(`Ctrl+E, Ctrl+E, and a click about ${ms} ms later on the sidebar row the slk look hid and t3 shows again in place: refused, nothing sent`, r.hidden && r.look === 't3' && r.after < 380 && !r.opened.length && /The page moved/.test(r.toast), r);
}
const lookLate = await lookClick(600);
check('Ctrl+E, Ctrl+E, and a click after the still time: it opens the row under the pointer', lookLate.look === 't3' && lookLate.opened.length === 1 && lookLate.opened[0] === lookLate.under, lookLate);

// Nothing in the sidebar takes the cursor from a box.
await leaveAll();
await show('day.html');
await page.asReader("(slk.pinned.view('slack'), true)");
// The reader puts the cursor in the box (a focus outside his act would
// be a move of the page's, which holds his keys).
await page.asReader("(document.getElementById('box').focus(), true)");
await page.type('the dock');
await show('notice-row.html');
await show('', reversed);
await page.type(' opens');
const box = await js("({ in: document.activeElement?.id, text: document.getElementById('box').value })");
await page.click('#pinned .pn-list .pn-row');
await sleep(150);
const stillIn = await js("document.activeElement?.id");
check('slk drawing the sidebar again, or a click on a row, leaves the cursor and the text in the box', box.in === 'box' && box.text === 'the dock opens' && stillIn === 'box', { box, stillIn });
await js("(() => { const b = document.getElementById('box'); b.value = ''; b.dispatchEvent(new Event('input', { bubbles: true })); b.blur(); })()");

// ---------- the page never sends a time ----------
const known = ['1h', '3h', 'evening', 'tomorrow', 'next-week', 'woken'];
// place is the counter of slk's place every request names (the wire's).
const own = ['type', 'id', 'team', 'channel', 'thread', 'message', 'until', 'move', 'place'];
const bad = s.posts.filter((p) => pinnedTypes.includes(p.type)).filter((p) => Object.keys(p).some((k) => !own.includes(k)) || (p.until !== undefined && !known.includes(p.until)) || (p.move !== undefined && !Number.isInteger(p.move)));
check('every action on a pinned thread names a snooze by its item and a move by its number, never a time', s.posts.some((p) => p.type === 'snooze-thread') && !bad.length, bad);

// ---------- every other state, shot ----------
await leaveAll();
await page.asReader("(slk.pinned.view('slack'), true)");
for (const name of ['checking', 'offline', 'first', 'parked', 'long', 'fifty', 'quiet-below', 'day-none-open']) {
  check(`${name}.html shows`, await show(`${name}.html`), name);
  await shotAll(name);
}
await show('long.html');
const longNow = await js("(() => { const t = [...document.querySelectorAll('#pinned .pn-row .ttl')].find((x) => x.textContent.length > 80); const c = [...document.querySelectorAll('#pinned .pn-row .ch')].find((x) => x.textContent.length > 40); return { title: t && t.scrollWidth > t.clientWidth && t.getBoundingClientRect().height <= 21, chan: c && c.scrollWidth > c.clientWidth, word: [...document.querySelectorAll('#pinned .pn-row .st')].every((w) => w.getBoundingClientRect().right <= document.getElementById('pinned').getBoundingClientRect().right) }; })()");
check('a long title is cut to one line and a long channel name is cut, and the word keeps its room', longNow.title && longNow.chan && longNow.word, longNow);
await show('fifty.html');
const fifty = await js("(() => { const l = document.querySelector('#pinned .pn-list'); return { scrolls: l.scrollHeight > l.clientHeight, foot: document.querySelector('#pinned .pn-foot').getBoundingClientRect().bottom <= innerHeight }; })()");
check('fifty pins: the list scrolls and the shelves stay in the window', fifty.scrolls && fifty.foot, fifty);
await page.size(760, 900);
await page.asReader("slk.pinned.view('thread')");
await sleep(150);
check('under 900 px the sidebar is 200 px', (await js("document.getElementById('pinned').getBoundingClientRect().width")) === 200, null);
await page.asReader("slk.pinned.view('slack')");
await page.size(1440, 900);

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
