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
// The open row at rest, in a picture: the keyboard's row and a hovered
// one have their own fill.
await leaveAll();
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 700, y: 500 });
await sleep(150);
await page.shot('pinned-open-row-at-rest-1440.png');
await enterFromList();
await shotAll('day');

// The Esc hint names where Esc goes: the conversation in the Slack view,
// the thread in the thread view (picker.mjs has the picker's).
const escFrom = async (view, col) => {
  await page.asReader(`(slk.pinnedList.leave(), slk.list.leave(), slk.pinned.view(${JSON.stringify(view)}), slk.focusColumn(document.getElementById(${JSON.stringify(col)})), slk.pinnedList.enter(), true)`);
  await sleep(100);
  const hint = await js("[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' ')).find((h) => h.startsWith('Esc')) || ''");
  if (view === 'slack') await page.shot('pinned-esc-hint-slack-view-1440.png');
  await page.key('Escape');
  await sleep(100);
  const w = await where();
  return { hint, view: w.view, col: w.col, inSide: w.inSide };
};
const escSlack = await escFrom('slack', 'channel');
const escThread = await escFrom('thread', 'thread');
check('the sidebar\'s Esc hint names where Esc goes: "Back to the conversation" in the Slack view, where Esc lands in the conversation, and "Back to the thread" in the thread view',
  escSlack.hint === 'Esc Back to the conversation' && escSlack.view === 'slack' && escSlack.col === 'channel' && !escSlack.inSide
  && escThread.hint === 'Esc Back to the thread' && escThread.view === 'thread' && escThread.col === 'thread' && !escThread.inSide, { escSlack, escThread });
await leaveAll();
await enterFromList();

// ---------- the keyboard in the sidebar ----------
await page.key('g');
await page.key('g');
const first = (await where()).at;
await page.key('j');
const second = (await where()).at;
await page.key('G');
const last = (await where()).at;
check('g g, j and G move the keyboard over the nav rows, the rows and the shelf headers', first === 'nav:new' && second === 'nav:jump' && last === 'shelf:settled', { first, second, last });

// Home and End move as g g and G do, the page keys move a page, and
// Space opens what Enter opens.
await page.key('Home');
const atHome = (await where()).at;
// g g puts the keyboard on the first row whether or not Home did, so the
// picture after End shows End's move alone.
await page.key('g');
await page.key('g');
await page.key('End');
const atEnd = (await where()).at;
await page.shot('pinned-end-key-1440.png');
// A page is what the list holds: in a window 600 px tall, a few rows.
await page.key('Home');
await page.size(1440, 600);
await sleep(150);
await page.key('PageDown');
const stopsNow = await js("[...document.querySelectorAll('#pinned .pn-stop')].filter((e) => e.getClientRects().length).map((e) => e.dataset.key || 'nav:' + e.dataset.nav)");
const atPage = (await where()).at;
await page.key('PageUp');
const atPageUp = (await where()).at;
await page.size(1440, 900);
await sleep(150);
check('Home and End move the keyboard to the first and the last row, as g g and G; Page Down moves it several rows down and Page Up back',
  atHome === first && atEnd === last && stopsNow.indexOf(atPage) > 1 && stopsNow.indexOf(atPage) < stopsNow.length - 1 && atPageUp === first, { atHome, atEnd, atPage, at: stopsNow.indexOf(atPage), atPageUp });
const spaceRow = (await js("document.querySelector('#pinned .pn-list .pn-row:not([aria-current])').dataset.key"));
await page.asReader(`slk.pinnedList.enter(${JSON.stringify(spaceRow)})`);
const spaceFrom = s.posts.length;
await page.key(' ');
await sleep(200);
const bySpace = posted(spaceFrom, 'open-pinned-thread').map((p) => `${p.channel}/${p.thread}`);
check('Space on a row opens its thread, as Enter does', JSON.stringify(bySpace) === JSON.stringify([spaceRow]), { bySpace, spaceRow });
await leaveAll();
await enterFromList();

// ---------- shelves ----------
const shelfState = () => js(`[...document.querySelectorAll('#pinned .pn-shelf')].map((s) => { const r = s.querySelector('.pn-srows'); return { shelf: s.dataset.shelf, open: s.classList.contains('open'), rows: [...s.querySelectorAll('.pn-row')].filter((x) => x.getClientRects().length).length, height: r.getBoundingClientRect().height, scrolls: r.scrollHeight > r.clientHeight + 1 }; })`);
// shelfGap is how far under its header a shelf's first shown row stands.
const shelfGap = (name) => js(`(() => { const s = document.querySelector('#pinned .pn-shelf[data-shelf="${name}"]'); const row = [...s.querySelectorAll('.pn-row')].find((r) => r.getClientRects().length); return row ? Math.round((row.getBoundingClientRect().top - s.querySelector('.pn-shead').getBoundingClientRect().bottom) * 10) / 10 : null; })()`);
await page.click('#pinned .pn-shelf[data-shelf="working"] .pn-shead');
const working = await shelfState();
const gaps = { working: await shelfGap('working') };
await shotAll('shelf-working');
await page.click('#pinned .pn-shelf[data-shelf="snoozed"] .pn-shead');
const snoozed = await shelfState();
gaps.snoozed = await shelfGap('snoozed');
await shotAll('shelf-snoozed');
await page.click('#pinned .pn-shelf[data-shelf="settled"] .pn-shead');
const settled = await shelfState();
gaps.settled = await shelfGap('settled');
const cap = await js('Math.min(236, innerHeight * 0.3)');
await shotAll('shelf-settled');
check('one shelf is open at a time', working.filter((x) => x.open).map((x) => x.shelf).join() === 'working' && snoozed.filter((x) => x.open).map((x) => x.shelf).join() === 'snoozed' && settled.filter((x) => x.open).map((x) => x.shelf).join() === 'settled', { working, snoozed, settled });
const st = settled.find((x) => x.shelf === 'settled');
check('an open shelf is at most min(236px, 30vh) and scrolls inside; Settled shows ten rows', st.height <= cap + 1 && st.scrolls && st.rows === 10, { st, cap });
await page.click('#pinned .pn-shelf[data-shelf="settled"] .pn-showmore:not([hidden])', { scroll: true });
const more = (await shelfState()).find((x) => x.shelf === 'settled');
check('"Show 2 more" shows the rest of Settled', more.rows === 12, more);
// In a window 600 px tall the list keeps a third of the window, less
// the room the Settings row takes under the foot (its height and
// margins, read from the page), with a shelf open, at every width: the
// open shelf gives way, scrolls inside what it has left with at least
// one whole row in view, and the foot ends inside the sidebar.
await page.asReader("slk.pinned.view('thread')");
const shortAt = [];
for (const w of [1440, 1100, 760]) {
  await page.size(w, 600);
  await sleep(150);
  const sh = (await shelfState()).find((x) => x.shelf === 'settled');
  shortAt.push({ w, shelf: Math.round(sh.height), scrolls: sh.scrolls, ...(await js(`(() => {
    const side = document.getElementById('pinned').getBoundingClientRect(), list = document.querySelector('#pinned .pn-list').getBoundingClientRect(), foot = document.querySelector('#pinned .pn-foot').getBoundingClientRect();
    const box = document.querySelector('#pinned .pn-shelf.open .pn-srows').getBoundingClientRect();
    const whole = [...document.querySelectorAll('#pinned .pn-shelf.open .pn-row')].filter((r) => { const b = r.getBoundingClientRect(); return b.height > 0 && b.top >= box.top - 1 && b.bottom <= box.bottom + 1; }).length;
    const way = document.querySelector('#pinned .pn-settings'), ws = getComputedStyle(way);
    const settingsRow = way.getBoundingClientRect().height + parseFloat(ws.marginTop) + parseFloat(ws.marginBottom);
    return { list: Math.round(list.height), settingsRow, least: Math.round(Math.min(240, innerHeight * 0.33) - settingsRow), footInside: foot.bottom <= side.bottom + 0.5, wholeShelfRows: whole };
  })()`)) });
  await page.shot(`pinned-shelf-settled-open-${w}x600.png`);
}
check('in a window 600 px tall, at 1440, 1100 and 760 wide, the list keeps a third of the window less the Settings row\'s 44 px with Settled open; the shelf takes at most 30vh, scrolls inside and shows at least one whole row at each width, and the foot ends inside the sidebar',
  shortAt.every((x) => x.settingsRow === 44 && x.list >= x.least - 1 && x.shelf <= 180 + 1 && x.scrolls && x.wholeShelfRows >= 1 && x.footInside), shortAt);
await page.size(1440, 900);
await page.asReader("slk.pinned.view('slack')");
await page.click('#pinned .pn-shelf[data-shelf="settled"] .pn-shead');

// What the reader opened in the sidebar is still so after a reload, as a
// folded group is (groups.mjs): the open shelf is kept in a cookie, by
// workspace, and a shelf he folded again stays folded.
const openShelves = async () => (await shelfState()).filter((x) => x.open).map((x) => x.shelf).join();
const reloaded = async () => {
  await page.open(s.url);
  await until(() => js("!!document.querySelector('#pinned .pn-shelf')"));
  await sleep(200);
  return openShelves();
};
await page.click('#pinned .pn-shelf[data-shelf="snoozed"] .pn-shead');
const shelfBefore = await openShelves();
const shelfAfter = await reloaded();
await page.shot('pinned-shelf-after-reload-1440.png');
await page.click('#pinned .pn-shelf[data-shelf="snoozed"] .pn-shead');
const shelfFolded = await reloaded();
check('the shelf the reader opened is open again after a reload, and one he folded stays folded', shelfBefore === 'snoozed' && shelfAfter === 'snoozed' && shelfFolded === '', { shelfBefore, shelfAfter, shelfFolded });

// A folded shelf shows the open thread's row, and only that row.
await show('day-open-shelf.html');
const folded = await shelfState();
const openShown = await js("[...document.querySelectorAll('#pinned .pn-shelf[data-shelf=\"snoozed\"] .pn-row')].filter((r) => r.getClientRects().length).map((r) => r.getAttribute('aria-current'))");
check('a folded shelf shows only the open thread\'s row', folded.every((x) => !x.open) && JSON.stringify(openShown) === '["true"]' && folded.find((x) => x.shelf === 'working').rows === 0, { folded, openShown });
gaps.folded = await shelfGap('snoozed');
check('a shelf\'s first row stands 4 px under its header: each open shelf\'s, and the open thread\'s row a folded shelf shows', Object.values(gaps).every((g) => g === 4), gaps);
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
// The page posts after his click in its own time: the row waits for the
// post it reads.
await until(() => posted(from, 'undo-thread-move').length > 0);
const undoPost = posted(from, 'undo-thread-move')[0];
const ring = fx('notice-shelf.html').match(/data-ring="C(\d+)\/([^"]+)"/);
check('Undo names the move and its thread', undoPost && undoPost.move === 7 && undoPost.channel === `C${ring[1]}` && undoPost.thread === ring[2], undoPost);
// Off the toast: the pointer on it holds it.
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 700, y: 500 });
await show('notice-row.html');
// The 5 seconds count from when the toast shows, which the page draws in
// its own time after slk's part.
await until(() => js("!document.getElementById('pn-toast').hidden"));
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

// A double-click on a row opens its thread once: the second click of
// the pair sends no second open.
await show('day.html');
await page.endHold(); // the [ above asked slk for a thread: no hold of it stands under the clicks
await leaveAll();
// A row whose title is under the pointer there: the [ above scrolled the
// list, and its first rows are behind the list's label.
const dbl = await js(`(() => { for (const t of document.querySelectorAll('#pinned .pn-list .pn-row:not([aria-current]) .ttl')) { const r = t.getBoundingClientRect(); const at = [Math.round(r.left + 30), Math.round(r.top + r.height / 2)]; if (document.elementFromPoint(at[0], at[1])?.closest('.ttl') === t) return at; } return null; })()`);
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: dbl[0], y: dbl[1] });
from = s.posts.length;
await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: dbl[0], y: dbl[1], button: 'left', clickCount: 1 });
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: dbl[0], y: dbl[1], button: 'left', clickCount: 1 });
page.refusedPress('the second click of a double-click: judged by the cell');
await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: dbl[0], y: dbl[1], button: 'left', clickCount: 2 });
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: dbl[0], y: dbl[1], button: 'left', clickCount: 2 });
await sleep(250);
const dblOpens = posted(from, 'open-pinned-thread').length;
await page.shot('pinned-double-click-1440.png');
check('a double-click on a row sends open-pinned-thread once', dblOpens === 1, { dblOpens, posts: posted(from).map((p) => p.type), dbl });
await page.endHold();
await leaveAll();

// ---------- the list's scroll ----------
// The list scrolls only to bring a row into view, by the smallest move
// that shows it clear of the list's fade: an edge with rows beyond it
// fades what it cuts over 12 px (a mask), and an edge with none does
// not.
const RAMP = 12;
const listAt = () => js(`(() => {
  const l = document.querySelector('#pinned .pn-list'), b = l.getBoundingClientRect();
  const rows = [...l.querySelectorAll('.pn-row')].filter((r) => r.getClientRects().length).map((r) => { const x = r.getBoundingClientRect(); return { key: r.dataset.key, top: x.top - b.top, bottom: x.bottom - b.bottom }; });
  const cs = getComputedStyle(l), mask = cs.maskImage && cs.maskImage !== 'none' ? cs.maskImage : cs.webkitMaskImage || 'none';
  // fades: which edges the mask fades, from its gradient as Chrome
  // gives it back ("to bottom" left out): clear at its start, and clear
  // at its end or, turned to run upwards, at its start.
  const clear = 'rgba(0, 0, 0, 0)', g = mask.replace('linear-gradient(', '').replace(/^to bottom, /, '');
  const fades = mask === 'none' ? '' : [g.startsWith(clear) && 'top', (g.startsWith('to top, ' + clear) || g.endsWith(clear + ')')) && 'end'].filter(Boolean).join(' ');
  return { top: l.scrollTop, max: l.scrollHeight - l.clientHeight, fades, ramp: (mask.match(/(\\d+)px/) || [])[1] || '', mask, rows };
})()`);
const scrollList = (y) => js(`(() => { const l = document.querySelector('#pinned .pn-list'); l.scrollTop = ${y}; l.dispatchEvent(new Event('scroll')); return l.scrollTop; })()`);
await show('day.html');
await leaveAll();
await scrollList(0);
const flat = await listAt();
const inView = flat.rows.filter((r) => r.top >= 0 && r.bottom <= -RAMP).map((r) => r.key);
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
check('a row that is in view, clear of the fade, does not scroll the list; at its top with rows beyond its bottom edge the list fades that edge alone, over 12 px',
  inView.length > 2 && afterSlkOpens === 0 && walked.every((t) => t === 0) && afterEnter.top === 0 && flat.max > 0 && flat.fades === 'end' && flat.ramp === String(RAMP) && afterEnter.fades === 'end', { inView, afterSlkOpens, walked, afterEnter: afterEnter.top, max: flat.max, mask: flat.mask });
await shotAll('list-cut-at-its-end', [1440]);
// A row cut at the bottom comes into view by what was cut and the fade's
// height more, or to the list's end.
await show('day.html');
await enterFromList();
await page.asReader(`(slk.pinnedList.enter(${JSON.stringify(outside.key)}), true)`);
const shown1 = await listAt();
const row1 = shown1.rows.find((r) => r.key === outside.key);
const wantTop = Math.min(outside.bottom + RAMP, flat.max);
check('a row outside the list comes into view by the smallest move that shows it clear of the fade, and the scrolled list fades the row its top edge cuts',
  outside && Math.abs(shown1.top - wantTop) < 1 && row1.bottom <= 0.5 && (row1.bottom <= -RAMP + 0.5 || shown1.top >= shown1.max - 1) && /top/.test(shown1.fades) && (shown1.fades === 'top end') === (shown1.top < shown1.max - 1),
  { outside, top: shown1.top, wantTop, max: shown1.max, row1, fades: shown1.fades, mask: shown1.mask });
await shotAll('list-scrolled');
await scrollList(Math.round(flat.max / 2));
const midway = await listAt();
await page.shot('pinned-list-cut-at-both-edges-1440.png');
await scrollList(flat.max);
const atEndOfList = await listAt();
await leaveAll();
await scrollList(0);
const backAtTop = await listAt();
// A window tall enough for every row: nothing to scroll to, no fade.
await page.size(1440, 2000);
await sleep(200);
const roomy = await listAt();
await page.size(1440, 900);
await sleep(150);
check('scrolled midway the list fades at both edges, at its end at its top alone, back at its top at its end alone; a list with every row in view fades nowhere',
  midway.fades === 'top end' && atEndOfList.fades === 'top' && backAtTop.fades === 'end' && roomy.max <= 0 && roomy.fades === '', { midway: [midway.top, midway.fades], atEnd: [atEndOfList.top, atEndOfList.fades], backAtTop: backAtTop.fades, roomy: [roomy.max, roomy.fades, roomy.mask] });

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
