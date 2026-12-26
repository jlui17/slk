// Thread groups in the pinned sidebar (pinned.js, pinned.css; docs/fork.md,
// "Thread groups"), drawn from the parts slk renders
// (fixture/pinned/groups*.html, written by internal/ui's
// TestPinnedSidebarFixtures): each group is a header over its rows in
// slk's order; a name is the reader's text, escaped, and a right-to-left
// one keeps the row's order; Enter or a click folds a group, which is
// kept across a reload; a folded group shows the open thread's row; T
// opens a thread's group menu and a group's own; New group…, Rename… and
// Icon… open a field whose letters are never the sidebar's keys and whose
// Enter does not end an input method's word; Ungroup… asks first. The
// press rule holds: a header or row slk drew in a new place is refused
// for 400 ms, the reader's own fold is judged by what it moved (the header
// that stayed acts at once, what moved waits), and a menu or the field
// that closes uncovers what it covered. The slk look draws none of
// it. Run on lib.mjs's stub with fixture/merged/thread and headless
// Chrome; every name is invented.
//
//   node tools/pagetest/groups.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import path from 'node:path';
import { lookOf, stub, browser, check, done, sleep, esc, fixture, shots } from './lib.mjs';

const base = (n) => {
  const f = path.join(fixture('merged', 'thread'), `${n}.html`);
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
};
const fx = (n) => fs.readFileSync(fixture('pinned', n), 'utf8');
const NAME = '<b>"Q&A"</b> & שחרור'; // group 2's name, as the reader typed it

const state = { pinned: fx('groups.html'), outcomes: [] };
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
const posted = (from, type) => s.posts.slice(from).filter((p) => !type || p.type === type);
// order is the list's headers ("g<id>") and rows (their keys) as an
// html part draws them, or as the page shows them.
const orderOf = (html) => [...html.split('<div class="pn-foot">')[0].matchAll(/class="pn-ghead pn-stop" role="button" data-key="group:(\d+)"|class="pn-row pn-stop" role="button" data-key="([^"]+)"/g)].map((m) => (m[1] ? `g${m[1]}` : m[2]));
const pageOrder = () => js("[...document.querySelectorAll('#pinned .pn-list .pn-ghead, #pinned .pn-list .pn-row')].map((e) => e.classList.contains('pn-ghead') ? 'g' + e.dataset.group : e.dataset.key)");
const show = async (html) => {
  state.pinned = html;
  s.push('pinned');
  const want = JSON.stringify(orderOf(html));
  const ok = await until(async () => JSON.stringify(await pageOrder()) === want);
  await sleep(60);
  return ok;
};
const where = () => js("({ view: frameEl.dataset.view ?? null, inSide: slk.pinnedList.active(), at: slk.rows.lists.find((l) => l.name === 'pinned').key(), cursor: document.activeElement?.className || document.activeElement?.tagName, top: slk.top()?.name || '' })");
const menu = (name) => js(`(() => { const m = document.querySelector('.pn-menu[data-menu="${name}"]'); if (!m || m.hidden) return null; const r = m.getBoundingClientRect(); return { box: [r.left, r.top, r.right, r.bottom], lab: [...m.querySelectorAll('.lab')].map((l) => l.textContent), items: [...m.querySelectorAll('.pn-ri')].map((i) => i.textContent), html: m.innerHTML, at: m.querySelector('.at')?.textContent || '' }; })()`);
// field is the group field that is open: the popup (New group, Group
// icon), or the title field in place over a group's name (Rename…).
const field = () => js(`(() => {
  const f = document.querySelector('.pn-field');
  if (f && !f.hidden) return { value: f.querySelector('input').value, label: f.querySelector('.lab').textContent, hint: f.querySelector('.fn').textContent, focused: document.activeElement === f.querySelector('input') };
  const b = document.querySelector('.pn-rename-box');
  if (!b || b.hidden) return null;
  const i = b.querySelector('input'), r = i.getBoundingClientRect(), ic = getComputedStyle(i), bc = getComputedStyle(b);
  // The header it stands in: the one whose row it shares.
  const head = [...document.querySelectorAll('#pinned .pn-ghead')].find((h) => { const x = h.getBoundingClientRect(); return x.height > 0 && Math.abs(x.top - r.top) < 2; });
  const box = (sel) => { const e = head?.querySelector(sel); return e && e.getClientRects().length ? e.getBoundingClientRect() : null; };
  const hb = head?.getBoundingClientRect(), nm = box(':scope > .nm'), nc = head && getComputedStyle(head.querySelector(':scope > .nm'));
  const covers = (x) => !!x && r.left <= x.left + 0.5 && r.right >= x.right - 0.5 && r.top <= x.top + 0.5 && r.bottom >= x.bottom - 0.5;
  const clear = (x) => !!x && x.right <= r.left + 0.5;
  const hintEl = b.querySelector('.fn');
  return { value: i.value, label: i.getAttribute('aria-label'), hint: hintEl.getClientRects().length ? hintEl.textContent : '', focused: document.activeElement === i, inPlace: true, overName: covers(nm), all: i.selectionStart === 0 && i.selectionEnd === i.value.length,
    // Its text starts where the name's did, in the name's size and weight; it is the header's height.
    textAt: nm ? Math.round((r.left + parseFloat(ic.borderLeftWidth) + parseFloat(ic.paddingLeft) - nm.left) * 10) / 10 : null,
    font: [ic.fontSize, ic.fontWeight, ic.fontFamily].join(' '), nameFont: nc ? [nc.fontSize, nc.fontWeight, nc.fontFamily].join(' ') : '',
    tall: hb ? [Math.round((r.top - hb.top) * 10) / 10, Math.round((r.bottom - hb.bottom) * 10) / 10] : null, toEdge: hb ? Math.round((hb.right - r.right) * 10) / 10 : null,
    // What it leaves: the chevron and the icon; what it covers: the count (or a folded group's word) and the "…".
    leaves: clear(box('.chev')) && clear(box('.gi')), hides: [box('.pn-count') || box('.st'), box('.pn-more')].every(covers),
    bare: bc.borderTopWidth === '0px' && bc.boxShadow === 'none' && bc.backgroundColor === 'rgba(0, 0, 0, 0)',
    part: document.getElementById('keys-part')?.textContent || '', keys: [...document.querySelectorAll('#hints > *')].map((h) => h.textContent.trim().replace(/\\s+/g, ' ')) };
})()`);
const leaveAll = async () => {
  for (let i = 0; i < 3; i++) await page.key('Escape');
  await page.asReader("(slk.pinnedList.leave(), slk.list.leave(), slk.pinned.view('slack'), document.activeElement?.blur?.(), true)");
  await sleep(80);
};
// pointAt is the middle of the first line of el (a selector).
const pointAt = (sel) => js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + 10)]; })()`);
// answerAt is the middle of the open group menu's item of action.
const answerAt = (action) => js(`(() => { const r = document.querySelector('.pn-menu[data-menu="group"] [data-action="${action}"]').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()`);
const enterAt = async (key) => {
  await page.asReader(`(slk.pinnedList.enter(${JSON.stringify(key)}), slk.keyline())`);
  await sleep(60);
};
// unfoldAll clears the page's folds (its cookie too) for the next cell.
const unfoldAll = async () => {
  for (const id of await js("[...document.querySelectorAll('#pinned .pn-group.folded')].map((g) => g.dataset.group)")) {
    await enterAt(`group:${id}`);
    await page.key('Enter');
  }
};
const shotAll = async (name, widths = [1440, 1100, 760]) => {
  for (const w of widths) {
    await page.size(w, 900);
    await sleep(150);
    await page.shot(`groups-${name}-${w}.png`);
  }
  await page.size(1440, 900);
  await sleep(100);
};

await until(() => js("!!document.querySelector('#pinned .pn-row')"));
if (look !== 't3') {
  check('slk: the slk look draws no pinned sidebar, so no group shows', !(await js("[...document.querySelectorAll('#pinned .pn-ghead')].some((h) => h.getClientRects().length)")), null);
  check('no script errors', !page.scriptErrors().length, page.scriptErrors());
  done();
}

// ---------- slk's blocks, drawn ----------
const groups = fx('groups.html');
await show(groups);
await page.asReader("slk.pinned.view('thread')");
await sleep(100);
const drawn = await pageOrder();
check('groups.html: each group is a header over its rows, in slk\'s order', JSON.stringify(drawn) === JSON.stringify(orderOf(groups)) && drawn.filter((k) => k[0] === 'g').length === 2 && drawn[0] === 'g1', { drawn });
const inBlock = await js("[...document.querySelectorAll('#pinned .pn-group')].every((g) => [...g.querySelectorAll('.pn-row')].every((r) => r.dataset.group === g.dataset.group))");
check('every row under a header is that group\'s', inBlock, null);

// The reader's name is text: escaped, its tags never markup, and a
// right-to-left name keeps the header's order (chevron, name, count).
const named = await js(`(() => {
  const h = document.querySelector('#pinned .pn-ghead[data-group="2"]');
  const nm = h.querySelector('.nm');
  const r = (el) => el.getBoundingClientRect();
  return { text: nm.textContent, bdi: !!nm.querySelector('bdi'), markup: !!h.querySelector('.nm b'), title: h.title, chev: r(h.querySelector('.chev')).right <= r(nm).left + 1, count: r(h.querySelector('.pn-count')).left >= r(nm).right - 1, icon: h.querySelector('.gi')?.textContent, listed: document.querySelector('#pinned .pn-groups .pn-gi[data-group="2"]')?.dataset.name, ask: h.querySelector('.pn-gask').textContent };
})()`);
check('a name with < " & and right-to-left text shows as typed, never as markup, isolated, and the header keeps chevron, name, count from the left',
  named.text === NAME && named.bdi && !named.markup && named.title === NAME && named.chev && named.count && named.icon === 'QA' && named.listed === NAME && named.ask === `Ungroup ${NAME}? Its 3 threads stay pinned.`, named);
// A snoozed member sits flat on its shelf, its group named on its row.
await page.asReader("(document.querySelector('#pinned .pn-shelf[data-shelf=\"snoozed\"] .pn-shead').click(), true)");
await sleep(100);
const tag = await js("[...document.querySelectorAll('#pinned .pn-shelf[data-shelf=\"snoozed\"] .pn-row')].map((r) => r.querySelector('.pn-gtag')?.textContent || '').filter(Boolean)");
check('a snoozed member sits on the Snoozed shelf with its group\'s icon and name', JSON.stringify(tag) === JSON.stringify(['🚀Kiosk launch']), tag);
await page.asReader("(document.querySelector('#pinned .pn-shelf[data-shelf=\"snoozed\"] .pn-shead').click(), true)");
await shotAll('two-groups');

// ---------- folding ----------
await leaveAll();
await page.asReader("slk.pinned.view('thread')");
await enterAt('group:1');
await page.key('Enter');
const g1 = await js(`(() => {
  const g = document.querySelector('#pinned .pn-group[data-group="1"]');
  const h = g.querySelector('.pn-ghead');
  const shows = (el) => !!el && el.getClientRects().length > 0;
  return { folded: g.classList.contains('folded'), expanded: h.getAttribute('aria-expanded'), rows: [...g.querySelectorAll('.pn-row')].filter(shows).length, word: shows(h.querySelector('.st')) ? h.querySelector('.st').textContent : '', count: shows(h.querySelector('.pn-count')), rank: h.dataset.rank, ground: getComputedStyle(h).backgroundColor };
})()`);
check('Enter on a header folds its group: its rows hide, and the header shows its loudest member\'s word with its shape in place of the count, on that row\'s ground',
  g1.folded && g1.expanded === 'false' && g1.rows === 0 && g1.word === 'Halted 18 h' && !g1.count && g1.rank === 'needs' && g1.ground !== 'rgba(0, 0, 0, 0)', g1);
await page.key('j');
const afterJ = (await where()).at;
const firstAfter = await js("[...document.querySelectorAll('#pinned .pn-list .pn-row')].find((r) => !r.closest('.pn-group'))?.dataset.key");
check('j from a folded header goes to the next row that shows, past the folded rows', afterJ === firstAfter, { afterJ, firstAfter });
await shotAll('one-folded');
// The folded header at rest and hovered, the sidebar alone, in the
// 256 px, 240 px and 200 px sidebar: the name takes the room to the chip,
// and the "…" shows over the header's end, standing in its place
// unseen all along, the chip giving way while it shows.
const sideShot = async (name) => {
  const r = await js("(() => { const b = document.getElementById('pinned').getBoundingClientRect(); return [b.left, b.top, b.width, Math.min(b.height, 520)]; })()");
  const c = await page.cdp('Page.captureScreenshot', { format: 'png', clip: { x: r[0], y: r[1], width: r[2], height: r[3], scale: 2 } });
  fs.writeFileSync(path.join(shots, `groups-${name}.png`), Buffer.from(c.data, 'base64'));
};
const headLayout = () => js(`(() => {
  const h = document.querySelector('#pinned .pn-ghead[data-group="1"]'), hb = h.getBoundingClientRect();
  const nm = h.querySelector('.nm'), st = h.querySelector('.st'), more = h.querySelector('.pn-more');
  const box = (e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]; };
  const hits = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
  const mb = box(more), sb = box(st), nb = box(nm);
  const shown = getComputedStyle(more).opacity === '1';
  return { side: Math.round(document.getElementById('pinned').getBoundingClientRect().width), name: nm.textContent, whole: nm.scrollWidth <= nm.clientWidth + 1, nameW: Math.round(nb[2] - nb[0]), free: Math.round(hb.right - sb[2]), more: mb, shown, inside: mb[0] >= hb.left && mb[2] <= hb.right, clear: !shown || (!hits(mb, sb) && !hits(mb, nb)) };
})()`);
const headShots = [];
for (const at of [[1440, 0], [1440, 240], [760, 0]]) {
  const w = at[1] || at[0];
  await page.size(at[0], 900);
  await js(`(document.getElementById('pinned').style.width = ${JSON.stringify(at[1] ? at[1] + 'px' : '')}, 0)`);
  await sleep(200);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at[0] - 40, y: 450 });
  // The "…" fades in with the page's frames (motion.css, --reveal), and
  // counts as shown once it is whole: each read waits for the state it
  // reads, where a read after a set 150 ms found the "…" part way in
  // when the page had drawn too few frames by then.
  await until(async () => !(await headLayout()).shown);
  const rest = await headLayout();
  await sideShot(`folded-header-rest-${w}`);
  const hp = await pointAt('#pinned .pn-ghead[data-group="1"]');
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: hp[0], y: hp[1] });
  await until(async () => (await headLayout()).shown);
  const hover = await headLayout();
  await sideShot(`folded-header-hover-${w}`);
  headShots.push({ w, rest, hover });
}
await page.size(1440, 900);
await js("(document.getElementById('pinned').style.width = '', 0)");
await sleep(150);
check('the folded header\'s name takes the room the unseen "…" leaves at rest (the chip at the header\'s end, the name whole in the 256 px sidebar and wider than while hovered in the 240 px and 200 px one); hovered, the "…" shows over that end in the place it held unseen, clear of the chip and the name',
  headShots.every(({ rest, hover }) => !rest.shown && hover.shown && hover.inside && hover.clear && JSON.stringify(rest.more) === JSON.stringify(hover.more) && rest.free <= 12 && rest.nameW >= hover.nameW + 20) && headShots.find((h) => h.rest.side === 256)?.rest.whole, headShots);
// Kept across a reload: the cookie holds it, by workspace and group.
await page.open(s.url);
await until(() => js("!!document.querySelector('#pinned .pn-ghead')"));
await sleep(200);
const kept = await js("[...document.querySelectorAll('#pinned .pn-group.folded')].map((g) => g.dataset.group)");
check('a folded group is folded again after the page loads again', JSON.stringify(kept) === '["1"]', kept);
await page.asReader("slk.pinned.view('thread')");
await unfoldAll();
// A folded group shows the open thread's row.
await show(fx('groups-open.html'));
await enterAt('group:2');
await page.key('Enter');
const openRow = await js("[...document.querySelectorAll('#pinned .pn-group[data-group=\"2\"] .pn-row')].filter((r) => r.getClientRects().length).map((r) => r.getAttribute('aria-current'))");
check('a folded group shows its open thread\'s row only', JSON.stringify(openRow) === '["true"]', openRow);
// [ and ] skip a folded group's other rows.
await leaveAll();
await page.asReader("slk.pinned.view('thread')");
await enterAt(await js("document.querySelector('#pinned .pn-group[data-group=\"2\"] .pn-row[aria-current]').dataset.key"));
let from = s.posts.length;
await page.key(']');
await sleep(150);
const next = posted(from, 'open-pinned-thread')[0];
const shownAfter = await js("(() => { const rows = [...document.querySelectorAll('#pinned .pn-row')].filter((r) => r.getClientRects().length); const i = rows.findIndex((r) => r.getAttribute('aria-current') === 'true'); return rows[i + 1]?.dataset.key; })()");
check('] from a folded group\'s open row opens the next row that shows, not a folded one', next && `${next.channel}/${next.thread}` === shownAfter, { next, shownAfter });
await unfoldAll();
await show(groups);

// ---------- T: a thread's group menu ----------
await leaveAll();
await page.asReader("slk.pinned.view('thread')");
const loose = await js("document.querySelector('#pinned .pn-list .pn-row:not([data-group])').dataset.key");
await enterAt(loose);
await page.key('T');
const gm = await menu('groups');
check('T on an ungrouped row opens its group menu: each group with its icon and name, as text, then New group…',
  gm && gm.lab[0] === 'Add to group' && JSON.stringify(gm.items) === JSON.stringify([`QA${NAME}`, '🚀Kiosk launch', 'New group…']) && !/<b>/.test(gm.html) && gm.box[2] <= 1440 - 8, gm);
await shotAll('group-menu', [1440]);
from = s.posts.length;
await page.key('Enter');
await sleep(150);
const set = posted(from, 'set-thread-group')[0];
check('Enter on a group sends set-thread-group with that group, for the row\'s thread', set && set.group === 2 && `${set.channel}/${set.thread}` === loose && !(await menu('groups')), set);
const member = await js("document.querySelector('#pinned .pn-group[data-group=\"1\"] .pn-row').dataset.key");
await enterAt(member);
await page.key('T');
const gm2 = await menu('groups');
check('T on a grouped row: Move to group, the other group, New group…, Remove from group', gm2 && gm2.lab[0] === 'Move to group' && JSON.stringify(gm2.items) === JSON.stringify([`QA${NAME}`, 'New group…', 'Remove from group']), gm2);
from = s.posts.length;
await page.key('k');
await page.key('Enter');
await sleep(150);
const removed = posted(from, 'set-thread-group')[0];
check('Remove from group sends set-thread-group with no group', removed && removed.group === 0 && `${removed.channel}/${removed.thread}` === member, removed);
// The row's "…" has the item, with T beside it; T there opens the group menu.
await enterAt(loose);
await page.click('#pinned .pn-row.at .pn-more');
const rm = await menu('row');
await page.key('T');
const viaRow = await menu('groups');
check('the row\'s "…" has Add to group… with T beside it, and T there opens the group menu', rm && rm.items.includes('Add to group…T') && viaRow && !(await menu('row')), { rm: rm?.items, viaRow: !!viaRow });
await page.key('Escape');

// ---------- New group…: the field ----------
await leaveAll();
await page.asReader("slk.pinned.view('thread')");
await enterAt(loose);
await page.key('T');
await page.key('k'); // wraps to New group…
await page.key('Enter');
const f0 = await field();
from = s.posts.length;
for (const k of ['T', 'e', 'w', 'f', 's', 'n', 'g', 'j', 'k', '[', ']', '?', ' ', 'x']) await page.key(k);
const f1 = await field();
const quiet = { posts: posted(from).length, view: await js('frameEl.dataset.view'), menus: await js("[...document.querySelectorAll('.pn-menu:not(.pn-field)')].filter((m) => !m.hidden).length"), top: (await where()).top };
check('New group… opens the field with the cursor in it; T, e, w, f, s, n, g, j, k, [, ], ? and space type into it and act as no key of the sidebar or the page',
  f0 && f0.focused && f0.label === 'New group' && f0.value === '' && f1 && f1.value === 'Tewfsngjk[]? x' && quiet.posts === 0 && quiet.view === 'thread' && quiet.menus === 0 && quiet.top === 'pinned-field', { f0, f1, quiet });
await shotAll('field', [1440]);
await page.key('Enter');
await sleep(150);
const made = posted(from, 'new-thread-group')[0];
const back = await where();
check('Enter sends new-thread-group with the name as typed, for the row\'s thread, closes the field and puts the keyboard back on the row',
  made && made.name === 'Tewfsngjk[]? x' && `${made.channel}/${made.thread}` === loose && !(await field()) && back.inSide && back.at === loose, { made, back });
// An input method: the Enter that ends its word ends only the word.
await sleep(450); // a key within 400 ms of the field giving the keys back is refused (fieldBack, below)
await page.key('T');
await page.key('k');
await page.key('Enter');
await page.type('ab');
from = s.posts.length;
await page.cdp('Input.imeSetComposition', { text: 'にほ', selectionStart: 2, selectionEnd: 2 });
await sleep(100);
await js("document.querySelector('.pn-field input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, isComposing: true, bubbles: true, cancelable: true }))");
await js("document.querySelector('.pn-field input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true, cancelable: true }))");
await sleep(150);
const composing = { field: await field(), posts: posted(from).length };
await page.cdp('Input.insertText', { text: 'にほん' });
await page.key('Enter');
await sleep(150);
const ime = posted(from, 'new-thread-group')[0];
check('during an input method\'s word, its Enter (isComposing, or key code 229) saves nothing and keeps the field; the next Enter saves the whole name',
  composing.field && composing.posts === 0 && ime && ime.name === 'abにほん', { composing, ime });
// Esc cancels: nothing sent, the keyboard back on the row.
await sleep(450);
await page.key('T');
await page.key('k');
await page.key('Enter');
await page.type('never');
from = s.posts.length;
await page.key('Escape');
const esced = await where();
check('Esc in the field sends nothing and puts the keyboard back on the row', !(await field()) && !posted(from).length && esced.inSide && esced.at === loose, esced);
await sleep(450);

// ---------- a group's menu: Rename…, Icon…, Ungroup… ----------
await enterAt('group:1');
await page.key('T');
const hm = await menu('group');
check('T on a header opens the group\'s menu: Rename…, Icon…, Ungroup…', hm && JSON.stringify(hm.items) === JSON.stringify(['Rename…r', 'Icon…i', 'Ungroup…']), hm);
await page.key('Enter');
const rf = await field();
await page.shot('groups-rename-in-place-1440.png');
await page.type('Dock & yard');
from = s.posts.length;
await page.key('Enter');
await sleep(150);
const renamed = posted(from, 'edit-thread-group')[0];
check('Rename… opens the name\'s field in the group\'s header, no popup: the name in it, all of it selected; Enter sends edit-thread-group with the group and the new name only',
  rf && rf.inPlace && rf.overName && rf.all && rf.focused && rf.label === 'Name of this group' && rf.value === 'Kiosk launch' && renamed && renamed.group === 1 && renamed.name === 'Dock & yard' && !('icon' in renamed) && renamed.channel === '' && renamed.thread === '', { rf, renamed });
// The field is the name, being typed: its text starts where the name's
// did, in the name's size and weight, in a field as tall as the header
// that runs to the header's right edge, over the count and the "…" and
// beside the chevron and the icon. It has no box of its own round it and
// no hint under it: the key line names it and its keys.
const inHead = (f) => !!f && Math.abs(f.textAt) <= 0.5 && f.font === f.nameFont && f.tall.every((d) => Math.abs(d) <= 0.5) && Math.abs(f.toEdge) <= 0.5 && f.leaves && f.hides && f.bare && f.hint === '';
check('the group\'s name field starts its text at the name\'s left edge in the name\'s size and weight, is the header\'s height, covers the name, the count and the "…" and leaves the chevron and the icon; no box round it, no hint under it',
  inHead(rf), rf);
check('... and the key line names it "Group name" with "↵ Save" and "Esc Cancel"', rf?.part === 'Group name' && rf.keys.includes('↵ Save') && rf.keys.includes('Esc Cancel'), { part: rf?.part, keys: rf?.keys });
await sleep(450);
await page.key('T');
await page.key('j');
await page.key('Enter');
const icf = await field();
await page.type('KL');
from = s.posts.length;
await page.key('Enter');
await sleep(150);
const iconed = posted(from, 'edit-thread-group')[0];
check('Icon… opens the field with the icon; Enter sends edit-thread-group with the icon only', icf && icf.value === '🚀' && iconed && iconed.group === 1 && iconed.icon === 'KL' && !('name' in iconed), { icf, iconed });
await sleep(450);

// A group's menu reads and takes keys as a thread's menu does: an icon
// on every item, and r for Rename…, i for Icon….
await page.key('T');
const gItems = await js(`[...document.querySelectorAll('.pn-menu[data-menu="group"] .pn-ri')].map((i) => [i.querySelector('.nm').textContent, !!i.querySelector('svg.i'), i.querySelector('.r')?.textContent || ''])`);
await page.shot('groups-group-menu-keys-1440.png');
await page.key('r');
const byR = await field();
await page.key('Escape');
await sleep(450);
await page.key('T');
await page.key('i');
const byI = await field();
await page.key('Escape');
await sleep(450);
check('a group\'s menu shows an icon on every item and r and i beside Rename… and Icon…; r opens the name field and i the icon field, whose hint names its keys, as r renames from a thread\'s menu',
  JSON.stringify(gItems) === JSON.stringify([['Rename…', true, 'r'], ['Icon…', true, 'i'], ['Ungroup…', true, '']]) && byR?.label === 'Name of this group' && byI?.label === 'Group icon' && / ↵ saves, Esc cancels\.$/.test(byI.hint), { gItems, byR, byI });
// The name's field at 760 px, and with a name longer than the header:
// the same place and size, the name's end scrolled inside it.
const LONG = 'Kiosk launch and the autumn warehouse inventory';
const renameAt = async (width, html, name) => {
  await show(html);
  await until(async () => (await js("document.querySelector('#pinned .pn-ghead[data-key=\"group:1\"] > .nm').textContent")) === (name === 'long-name' ? LONG : 'Kiosk launch'));
  await page.size(width, 900);
  await sleep(200);
  await enterAt('group:1');
  await page.key('T');
  await page.key('r');
  await sleep(80);
  const f = await field();
  await page.shot(`groups-rename-${name}-${width}.png`);
  await page.key('Escape');
  await sleep(450);
  return f;
};
const narrowField = await renameAt(760, fx('groups.html'), 'in-place');
const longFields = [await renameAt(1440, fx('groups.html').replaceAll('Kiosk launch', LONG), 'long-name'), await renameAt(760, fx('groups.html').replaceAll('Kiosk launch', LONG), 'long-name')];
await page.size(1440, 900);
await show(fx('groups.html'));
check('at 760 px, and with a name longer than the header at 1440 and 760, the group\'s name field stands the same way: its text at the name\'s left edge, the header\'s height, to the header\'s right edge, beside the chevron and the icon, with the whole name in it',
  inHead(narrowField) && narrowField.value === 'Kiosk launch' && longFields.every((f) => inHead(f) && f.value === LONG), { narrowField, longFields });
// Ungroup… asks first, in the menu's place; n keeps, y ungroups.
await enterAt('group:2');
await page.key('T');
await page.key('k'); // wraps to Ungroup…
await page.key('Enter');
const ask = await menu('group');
check('Ungroup… asks in the menu\'s place, with the name as text and every thread counted', ask && ask.lab[0] === `Ungroup ${NAME}? Its 3 threads stay pinned.` && !/<b>/.test(ask.html) && JSON.stringify(ask.items) === '["Ungroup","Keep the group"]', ask);
await shotAll('ungroup-question', [1440]);
from = s.posts.length;
await page.key('n');
check('n keeps the group: the question closes and nothing is sent', !(await menu('group')) && !posted(from).length, null);
await page.key('T');
await page.key('k');
await page.key('Enter');
await page.untilClickActs(await answerAt('ungroup-yes')); // a y that came with the question is refused (below)
await page.key('y');
await sleep(150);
const ungrouped = posted(from, 'ungroup-threads')[0];
check('y ungroups: ungroup-threads with the group', ungrouped && ungrouped.group === 2 && !(await menu('group')), ungrouped);

// Ungroup has no Undo, so the question protects it: it opens with the
// keyboard on "Keep the group", and a key on "Ungroup" that comes
// within the still time of the question (page.js, slk.keyStill) is
// refused. Two Enters back to back on Ungroup… keep the group.
const toastNow = () => js("[...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.textContent).join('|')");
const clearToasts = () => js("(document.querySelectorAll('#keyline .toast').forEach((t) => (t.hidden = true)), 0)");
await enterAt('group:1');
await page.key('T');
await page.key('k');
from = s.posts.length;
await page.key('Enter');
await page.key('Enter');
await sleep(150);
const twice = { posts: posted(from).map((p) => p.type), menu: await menu('group') };
check('two Enters on Ungroup… back to back ungroup nothing: the question opens on "Keep the group" and the second Enter keeps the group', !twice.posts.length && !twice.menu, twice);
// The y and the Enter are meant inside the question's still time, and
// about eight round trips of this check stand between the question
// opening and the Enter: on a busy machine a key goes out after the still
// time and rightly ungroups. So a round whose key acted 380 ms or more
// after the Enter that opened the question, on the page's clock
// (slk.actedAt), is no round of this row and runs again, three times at
// most.
let askAt, quickY, onUngroup, quickEnter;
for (let tries = 0; tries < 3; tries++) {
  quickEnter = undefined;
  await sleep(450);
  await enterAt('group:1');
  await page.key('T');
  await page.key('k');
  from = s.posts.length;
  await page.key('Enter');
  askAt = (await menu('group'))?.at;
  const opened = await js("(document.querySelectorAll('#keyline .toast').forEach((t) => (t.hidden = true)), slk.actedAt())");
  await page.key('y');
  await sleep(120);
  const [toast, yAt] = await js("[[...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.textContent).join('|'), slk.actedAt()]");
  quickY = { posts: posted(from).map((p) => p.type), open: !!(await menu('group')), toast, after: Math.round(yAt - opened) };
  if (quickY.posts.length && quickY.after >= 380) {
    console.log('INFO the y went out after the still time, the round runs again:', JSON.stringify(quickY));
    continue;
  }
  await page.key('k');
  onUngroup = (await menu('group'))?.at;
  await page.key('Enter');
  const after = Math.round((await js('slk.actedAt()')) - opened);
  await sleep(120);
  quickEnter = { posts: posted(from).map((p) => p.type), open: !!(await menu('group')), after };
  if (!(quickEnter.posts.length && after >= 380)) break;
  console.log('INFO the Enter went out after the still time, the round runs again:', JSON.stringify(quickEnter));
}
check('the question opens with the keyboard on "Keep the group"; a y or an Enter on "Ungroup" within the still time of the question is refused, says why, and ungroups nothing',
  askAt === 'Keep the group' && !quickY.posts.length && quickY.open && /just opened/.test(quickY.toast) && onUngroup === 'Ungroup' && quickEnter && !quickEnter.posts.length && quickEnter.open, { askAt, quickY, onUngroup, quickEnter });
await page.untilClickActs(await answerAt('ungroup-yes'));
await page.key('Enter');
await sleep(150);
const lateEnter = posted(from, 'ungroup-threads')[0];
check('after the still time, Enter on "Ungroup" ungroups', lateEnter && lateEnter.group === 1 && !(await menu('group')), lateEnter);
await leaveAll();

// The field gives the keyboard back to its row or header when Enter
// saves: a second Enter that came with it is refused, so it opens no
// thread and folds no group, and says why.
const doubleEnter = async (open, type) => {
  await leaveAll();
  await page.asReader("slk.pinned.view('thread')");
  await open();
  await page.type(type);
  await clearToasts();
  const n = s.posts.length;
  await page.key('Enter');
  await page.key('Enter');
  await sleep(200);
  return { posts: posted(n).map((p) => p.type), field: !!(await field()), folded: await js("document.querySelectorAll('#pinned .pn-group.folded').length"), toast: await toastNow() };
};
const dNew = await doubleEnter(async () => { await enterAt(loose); await page.key('T'); await page.key('k'); await page.key('Enter'); }, 'Yard');
const dRename = await doubleEnter(async () => { await enterAt('group:1'); await page.key('T'); await page.key('Enter'); }, ' 2');
await sleep(450);
const dIcon = await doubleEnter(async () => { await enterAt('group:1'); await page.key('T'); await page.key('j'); await page.key('Enter'); await page.asReader("(document.querySelector('.pn-field input').value = '', true)"); }, 'Y');
await sleep(450);
check('two Enters back to back in the New group, Rename and Icon fields save once and do nothing else: no thread opens, no group folds, and the page says why',
  JSON.stringify(dNew.posts) === '["new-thread-group"]' && JSON.stringify(dRename.posts) === '["edit-thread-group"]' && JSON.stringify(dIcon.posts) === '["edit-thread-group"]' && [dNew, dRename, dIcon].every((d) => !d.field && d.folded === 0 && /field just closed/.test(d.toast)), { dNew, dRename, dIcon });

// A group that goes while its Rename field is open: the field closes
// and the page says the group is gone.
await leaveAll();
await show(groups);
await page.asReader("slk.pinned.view('thread')");
await enterAt('group:2');
await page.key('T');
await page.key('Enter');
await page.type(' and more');
const renaming = !!(await field());
await clearToasts();
const noG2 = await js(`(() => {
  const t = document.createElement('template');
  t.innerHTML = ${JSON.stringify(groups)};
  const g = t.content.querySelector('.pn-list .pn-group[data-group="2"]');
  for (const r of g.querySelectorAll('.pn-grows > .pn-row')) { delete r.dataset.group; g.before(r); }
  g.remove();
  t.content.querySelector('.pn-gi[data-group="2"]')?.remove();
  return t.innerHTML;
})()`);
await show(noG2);
await sleep(150);
const goneSaid = { renaming, field: !!(await field()), toast: await toastNow() };
check('a group that goes while its Rename field is open: the field closes and the page says "That group is gone."', goneSaid.renaming && !goneSaid.field && /That group is gone\./.test(goneSaid.toast), goneSaid);
await leaveAll();
await show(groups);

// A long icon slk drew anyway (an older slk's) stays in its box: the
// icon is clipped at 28 px and the name keeps its room.
const wideIcon = groups.replaceAll('<span class="gi">🚀</span>', '<span class="gi">WWWWWWWWWWWWWWWW</span>');
await show(wideIcon);
const giBox = await js("(() => { const h = document.querySelector('#pinned .pn-ghead[data-group=\"1\"]'); const gi = h.querySelector('.gi').getBoundingClientRect(), nm = h.querySelector('.nm').getBoundingClientRect(); return { gi: Math.round(gi.width), nm: Math.round(nm.width), changed: h.querySelector('.gi').textContent.length } })()");
check('a long icon is clipped to 28 px in the header and the name keeps its room', giBox.changed === 16 && giBox.gi <= 28 && giBox.nm >= 60, giBox);
await show(groups);

// ---------- a group menu taller than the window ----------
// With 24 groups in a window 600 px tall the menu fits the window and
// its groups scroll inside it, between two 1 px lines: its label stays
// at its top and "New group…" and "Remove from group" at its end. The
// keyboard's item is always in view: k from the first item wraps to the
// last, "Remove from group".
await leaveAll();
const manyGroups = Array.from({ length: 22 }, (_, i) => `<span class="pn-gi" role="menuitem" data-group="${100 + i}" data-name="Project ${i + 1}" data-icon=""><span class="nm"><bdi>Project ${i + 1}</bdi></span></span>`).join('');
await show(fx('groups.html').replace('<div class="pn-groups" hidden>', `<div class="pn-groups" hidden>${manyGroups}`));
await page.size(1440, 600);
await page.asReader("slk.pinned.view('thread')");
await enterAt(await js("document.querySelector('#pinned .pn-group[data-group=\"1\"] .pn-row').dataset.key"));
// A picture is taken at twice the scale, and Chrome then sends a
// mouseover at half the pointer's place, which a menu takes for the
// pointer moving onto an item: the pointer rests where neither place is
// in the menu, nor on a message.
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1300, y: 40 });
// What the key line said about the group that went (above) has gone by
// now, or is waited out: the pictures show the menu and nothing else.
for (let i = 0; i < 50 && await toastNow(); i++) await sleep(100);
await page.key('T');
await sleep(150);
const longMenu = () => js(`(() => { const m = document.querySelector('.pn-menu[data-menu="groups"]'); const r = m.getBoundingClientRect(); const list = m.querySelector('.pn-mlist'), lr = list.getBoundingClientRect();
  const at = m.querySelector('.at'), a = at?.getBoundingClientRect(), box = at && list.contains(at) ? lr : r; const lab = m.querySelector('.lab').getBoundingClientRect();
  // The share of a group's row that shows where the list's top edge and its bottom edge cut one (null: the edge cuts none).
  const cut = (edge) => { const b = [...list.querySelectorAll('.pn-ri')].map((i) => i.getBoundingClientRect()).find((b) => b.top < edge - 0.5 && b.bottom > edge + 0.5); return b ? Math.round((edge === lr.top ? b.bottom - edge : edge - b.top) / b.height * 100) / 100 : null; };
  return { box: [Math.round(r.top), Math.round(r.bottom)], innerHeight, items: m.querySelectorAll('.pn-ri').length, scrolls: list.scrollHeight > list.clientHeight, menuScrolls: m.scrollHeight > m.clientHeight, listTop: Math.round(list.scrollTop), listMax: Math.round(list.scrollHeight - list.clientHeight), cutTop: cut(lr.top), cutEnd: cut(lr.bottom), fades: ['cut-top', 'cut-end'].filter((c) => list.classList.contains(c)).join(' '),
    at: at?.textContent || '', atShows: !!a && a.top >= box.top - 0.5 && a.bottom <= box.bottom + 0.5 && a.top >= 0 && a.bottom <= innerHeight,
    // What stays: the label over the list, the last two items under it, a 1 px line on each side of the list.
    labShows: lab.top >= r.top && lab.bottom <= lr.top, labTop: Math.round(lab.top - r.top),
    foot: [...m.querySelectorAll(':scope > .pn-ri')].map((i) => { const b = i.getBoundingClientRect(); return i.textContent + (b.top >= lr.bottom && b.bottom <= r.bottom ? '' : ' (cut)'); }).join('|'),
    parts: [...m.children].map((c) => c.className.split(' ')[0] + (c.classList.contains('rule') ? ':' + c.getBoundingClientRect().height : '')).join(' ') }; })()`);
const longTop = await longMenu();
await page.shot('groups-long-menu-1440x600.png');
await page.key('k');
const longLast = await longMenu();
await page.shot('groups-long-menu-last-item-1440x600.png');
const upSeq = [];
for (let i = 0; i < 12; i++) {
  await page.key('k');
  upSeq.push(await js("document.querySelector('.pn-menu[data-menu=\"groups\"] .at')?.textContent || ''"));
}
const longMid = await longMenu();
await page.shot('groups-long-menu-scrolled-1440x600.png');
for (let i = 0; i < 13; i++) await page.key('j');
const longWrapped = await longMenu();
const longAll = [longTop, longLast, longMid, longWrapped];
check('a group menu with 24 groups in a 600 px window fits the window (8 px clear above and below) and its groups scroll inside it; the keyboard\'s item is in view on the first item, after k wraps to "Remove from group", twelve k further, and back on the first',
  longTop.items === 25 && longTop.scrolls && longAll.every((m) => m.box[0] >= 8 && m.box[1] <= m.innerHeight - 8 && m.atShows)
  && longLast.at === 'Remove from group' && longMid.at === 'Project 13' && longWrapped.at === longTop.at, { longTop, longLast, longMid, longWrapped, upSeq });
check('... its label stays at its top and "New group…" and "Remove from group" at its end, outside the part that scrolls and each behind a 1 px line, with the groups at their top, at their end and between',
  longAll.every((m) => !m.menuScrolls && m.labShows && m.labTop === longTop.labTop && m.foot === 'New group…|Remove from group' && m.parts === 'lab rule:1 pn-mlist rule:1 pn-ri pn-ri')
  && longTop.listTop === 0 && longMid.listTop > 0 && longWrapped.listTop === 0, longAll.map(({ listTop, labShows, labTop, foot, parts, menuScrolls }) => ({ listTop, labShows, labTop, foot, parts, menuScrolls })));
// The groups' part ends half way down a row, so the row its edge cuts
// says more groups are beyond it: a part that ended on a whole row read
// as all the groups there are.
const half = (x) => x !== null && Math.abs(x - 0.5) <= 0.15;
check('the groups that scroll end half way down a row, and the cut row fades as the pinned list\'s do: at their top the bottom edge cuts a group\'s row in half and fades it, and the top edge cuts none; at their end the top edge cuts one in half and fades it, and the bottom edge none',
  longTop.listTop === 0 && longTop.cutTop === null && half(longTop.cutEnd) && longTop.fades === 'cut-end' && longMid.listTop === longMid.listMax && half(longMid.cutTop) && longMid.cutEnd === null && longMid.fades === 'cut-top',
  [longTop, longMid].map(({ listTop, listMax, cutTop, cutEnd, fades, at }) => ({ listTop, listMax, cutTop, cutEnd, fades, at })));
await page.key('Escape');
await page.size(1440, 900);
await show(fx('groups.html'));

// ---------- a right-click on a group's header ----------
// It opens the group's menu at the pointer, as a thread's row opens its
// own (row-actions.mjs), and folds nothing.
await leaveAll();
await page.asReader("slk.pinned.view('thread')");
const headAt = await pointAt('#pinned .pn-ghead[data-group="2"]');
const foldedBefore = await js("document.querySelector('#pinned .pn-group[data-group=\"2\"]').classList.contains('folded')");
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: headAt[0], y: headAt[1] });
from = s.posts.length;
await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: headAt[0], y: headAt[1], button: 'right', clickCount: 1 });
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: headAt[0], y: headAt[1], button: 'right', clickCount: 1 });
await sleep(200);
const rcHead = await menu('group');
check('a right-click on a group\'s header opens the group\'s menu at the pointer (Rename…, Icon…, Ungroup…); the group stays as it was and nothing is sent',
  rcHead && ['Rename…', 'Icon…', 'Ungroup…'].every((w) => rcHead.items.some((i) => i.startsWith(w))) && Math.abs(rcHead.box[0] - headAt[0]) <= 1 && rcHead.box[1] >= headAt[1] && rcHead.box[1] <= headAt[1] + 8
  && (await js("document.querySelector('#pinned .pn-group[data-group=\"2\"]').classList.contains('folded')")) === foldedBefore && !posted(from).length, { rcHead, headAt });
await page.key('Escape');

// ---------- the press rule ----------
// pressAfter rests the pointer at pt, has slk send html, and clicks ms
// after the new drawing shows (drawnWhen holds): what the judge said then, and what came
// of the click.
// slk's raised order is drawn once group 2's header is above row 6,
// which it follows in groups.html.
const ROW6 = '#pinned .pn-row[data-key$="1765200006.000100"]';
const raisedNow = `(() => { const h = document.querySelector('#pinned .pn-ghead[data-group="2"]'); const r = document.querySelector('${ROW6}'); return !!h && !!r && !!(h.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING); })()`;
const pressAfter = async (pt, html, ms, drawnWhen = raisedNow) => {
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt[0], y: pt[1] });
  await sleep(500);
  await js("(document.querySelectorAll('#keyline .toast').forEach((t) => (t.hidden = true)), 0)");
  await js(`(() => {
    window.__press = 0;
    addEventListener('pointerdown', (e) => (window.__press = e.timeStamp), { capture: true, once: true });
    window.__drawn = new Promise((done) => {
      const tick = () => {
        if (!${drawnWhen}) return requestAnimationFrame(tick);
        done({ at: performance.now(), waits: slk.clickWaits(${pt[0]}, ${pt[1]}), under: document.elementFromPoint(${pt[0]}, ${pt[1]})?.closest('.pn-ghead, .pn-row')?.dataset.key || '' });
      };
      tick();
    });
    return 0;
  })()`);
  state.pinned = html;
  s.push('pinned');
  const drawnAt = await js('window.__drawn');
  await sleep(ms);
  const from = s.posts.length;
  const folds = await js("[...document.querySelectorAll('#pinned .pn-group.folded')].length");
  if (ms < 400) page.refusedPress('a click inside the still time after slk drew the sidebar anew');
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt[0], y: pt[1], button: 'left', clickCount: 1 });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt[0], y: pt[1], button: 'left', clickCount: 1 });
  await sleep(250);
  const after = Math.round((await js('window.__press')) - drawnAt.at);
  const toast = await js("[...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.textContent).join('|')");
  const opened = posted(from, 'open-pinned-thread').map((p) => `${p.channel}/${p.thread}`);
  const foldsAfter = await js("[...document.querySelectorAll('#pinned .pn-group.folded')].length");
  return { ms, after, ...drawnAt, opened, toast, folded: foldsAfter !== folds };
};
const risen = fx('groups-risen.html');
await leaveAll();
await page.asReader("slk.pinned.view('thread')");
await show(groups);
// Row 6's place: slk raises group 2's header there.
const headPt = await pointAt(ROW6);
const head = await pressAfter(headPt, risen, 80);
check(`a click about 80 ms after slk drew another group's header under the pointer is refused: the page moved, nothing folds`, head.under === 'group:2' && head.waits > 300 && head.after < 380 && !head.folded && /The page moved/.test(head.toast), head);
await show(groups);
await unfoldAll();
// The place of the row after row 6: group 2's first member lands there.
const rowPt = await pointAt(`${ROW6} + .pn-row`);
const row = await pressAfter(rowPt, risen, 80);
check('a click about 80 ms after slk drew a member row in a new place under the pointer is refused, and opens nothing', row.under && row.waits > 300 && row.after < 380 && !row.opened.length && /The page moved/.test(row.toast), row);
await show(groups);
const late = await pressAfter(rowPt, risen, 600);
check('a click 600 ms after it opens the row now under the pointer', late.opened.length === 1 && late.opened[0] === late.under, late);
await show(groups);
await unfoldAll();

// The reader's own fold is judged by what it moved (page.js, still rule A
// and clickChangedAim; pointer.mjs): every move is dated at the frame that
// shows it, his own act's too. The header the reader pressed reads
// otherwise now (aria-expanded, its words) and still holds the point he
// pressed (here it ends 3 px lower): it is still the control he aimed at,
// and a second press there acts at once, as both clicks of a double click
// do in the Slack app. What the fold moved from under the pointer waits
// the still time and then acts: the rows below it, and a header its own
// toggle took elsewhere (the Snoozed shelf's, which opens upward from the
// sidebar's foot). The two headers are told apart by the point alone: a
// press acts at once where the box the header stood still in and its box
// now both hold it (the record the header keeps), and waits anywhere else.
await leaveAll();
await page.asReader("slk.pinned.view('thread')");
const below = await js("document.querySelectorAll('#pinned .pn-list > .pn-row')[0].dataset.key");
const headBox = await pointAt('#pinned .pn-ghead[data-group="1"]');
await page.click('#pinned .pn-ghead[data-group="1"]');
const headTo = await pointAt('#pinned .pn-ghead[data-group="1"]');
const headHolds = await js(`!!document.elementFromPoint(${headBox[0]}, ${headBox[1]})?.closest('#pinned .pn-ghead[data-group="1"]')`);
const movedTo = await pointAt(`#pinned .pn-row[data-key="${below}"]`);
const own = await js(`({ head: slk.clickWaits(${headBox[0]}, ${headBox[1]}), row: slk.clickWaits(${movedTo[0]}, ${movedTo[1]}), folded: document.querySelector('#pinned .pn-group[data-group="1"]').classList.contains('folded') })`);
const shelfHead = await pointAt('#pinned .pn-shelf[data-shelf="snoozed"] > .pn-shead');
await page.click('#pinned .pn-shelf[data-shelf="snoozed"] > .pn-shead');
const shelfTo = await pointAt('#pinned .pn-shelf[data-shelf="snoozed"] > .pn-shead');
const shelf = await js(`slk.clickWaits(${shelfTo[0]}, ${shelfTo[1]})`);
await page.click('#pinned .pn-shelf[data-shelf="snoozed"] > .pn-shead');
from = s.posts.length;
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: movedTo[0], y: movedTo[1] });
await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: movedTo[0], y: movedTo[1], button: 'left', clickCount: 1 });
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: movedTo[0], y: movedTo[1], button: 'left', clickCount: 1 });
await sleep(250);
const ownOpened = posted(from, 'open-pinned-thread').map((p) => `${p.channel}/${p.thread}`);
await page.click('#pinned .pn-ghead[data-group="1"]');
const unfolded = await js(`!document.querySelector('#pinned .pn-group[data-group="1"]').classList.contains('folded')`);
check('the reader\'s own fold is judged by what it moved: the header the reader folded still holds the point pressed and a second press there acts at once, a row the fold moved waits the still time, and so does the Snoozed header, which its own toggle took elsewhere; then a press opens that row and unfolds the group',
  own.folded && headHolds && own.head === 0 && own.row > 300 && Math.abs(shelfTo[1] - shelfHead[1]) > 20 && shelf > 300 && headBox[1] < movedTo[1] && ownOpened.length === 1 && ownOpened[0] === below && unfolded, { own, headBox, headTo, headHolds, shelf, shelfHead, shelfTo, movedTo, ownOpened, unfolded });
await unfoldAll();

// A menu or the field that closes uncovers what it covered: a press
// there right after is refused, as on anything that came into sight.
// The still time left is read on the page's clock, with the time since
// his Esc (since) and whether the page dates what it uncovered at his Esc
// or after (dated): the wait is all of the still time but what passed
// since his Esc, however long this check's round trips took. He closes a
// menu he sees: the page learns of an open layer's box at a measure, which
// runs at a frame (page.js, measure), so a menu opened and closed inside
// one frame was never drawn, covered nothing he saw, and uncovers
// nothing. On a quiet machine this check's keys came that close.
const frames = () => js('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(0))))');
const uncovered = async (open, name) => {
  await leaveAll();
  await page.asReader("slk.pinned.view('thread')");
  await open();
  await frames();
  const box = await js(`(() => { const m = document.querySelector('.pn-menu[data-menu="${name}"]'); const r = m.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; })()`);
  const under = await js(`(() => {
    const m = document.querySelector('.pn-menu[data-menu="${name}"]');
    const r = m.getBoundingClientRect();
    m.style.visibility = 'hidden';
    let hit = null;
    for (let y = r.top + 4; y < r.bottom && !hit; y += 4) for (let x = r.left + 4; x < r.right && !hit; x += 6) { const c = slk.acting(document.elementFromPoint(x, y)); if (c && !m.contains(c)) hit = [Math.round(x), Math.round(y)]; }
    m.style.visibility = '';
    return hit;
  })()`);
  await page.key('Escape');
  const [waits, since, dated] = under ? await js(`(() => {
    const waits = slk.clickWaits(${under[0]}, ${under[1]});
    const at = slk.movedAt(slk.acting(document.elementFromPoint(${under[0]}, ${under[1]})));
    return [waits, Math.round(performance.now() - slk.actedAt()), at !== null && at >= slk.actedAt()];
  })()`) : [null, null, false];
  const later = under ? (await page.untilClickActs(under)) : null;
  return { box, under, waits, since, dated, later };
};
for (const [label, name, open] of [
  ["the thread's group menu", 'groups', async () => { await enterAt(loose); await page.key('T'); }],
  ["a group's menu", 'group', async () => { await enterAt('group:1'); await page.key('T'); }],
  ['the group field', 'field', async () => { await enterAt(loose); await page.key('T'); await page.key('k'); await page.key('Enter'); }],
]) {
  const u = await uncovered(open, name);
  check(`${label} closing (Esc) uncovers what it covered: a press there right after waits the still time, and later acts`, u.under && u.dated && u.waits >= 400 - u.since - 1 && u.later.left === 0 && u.later.waited <= 1000, u);
}

// A press outside the field closes it, as a press outside a menu
// closes the menu: what was typed is not saved, and the press does
// nothing else.
{
  await leaveAll();
  await page.asReader("slk.pinned.view('thread')");
  await enterAt(loose);
  await page.key('T');
  await page.key('k');
  await page.key('Enter');
  await page.type('Kept nowhere');
  const out = await js(`(() => { const r = document.querySelector('#pinned').getBoundingClientRect(); return [Math.round(r.right + 200), Math.round(r.top + r.height / 2)]; })()`);
  const n = s.posts.length;
  const opened = await js("!document.querySelector('.pn-menu[data-menu=\"field\"]').hidden");
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: out[0], y: out[1] });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: out[0], y: out[1], button: 'left', clickCount: 1 });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: out[0], y: out[1], button: 'left', clickCount: 1 });
  await sleep(250);
  const after = { closed: await js("document.querySelector('.pn-menu[data-menu=\"field\"]').hidden"), posts: posted(n).map((p) => p.type), top: await js("slk.top()?.name || ''") };
  check('a press outside the group field closes it, saves nothing and does nothing else', opened && after.closed && !after.posts.length && after.top === '', { opened, out, after });
}

// ---------- a member row's own buttons (row-actions.mjs) ----------
// A member row shows Snooze and Settle on hover as any row does, inside
// its indented box and clear of its title, in the 240 px sidebar and the
// 200 px one; a group's header shows none (no move on a whole group),
// and Move to group… stays in the member's "⋯" menu.
await show(groups);
await unfoldAll();
await leaveAll();
await page.asReader("slk.pinned.view('thread')");
const rowSel = (key) => `#pinned .pn-row[data-key="${key}"]`;
const hoverRow = async (key) => {
  const r = await js(`(() => { const el = document.querySelector(${JSON.stringify(rowSel(key))}); el?.scrollIntoView({ block: 'nearest' }); const r = el?.getBoundingClientRect(); return r ? [Math.round(r.left + 40), Math.round(r.top + 10)] : null; })()`);
  if (r) await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r[0], y: r[1] });
  await sleep(120);
  await page.eased(); // the row's buttons fade in (motion.css)
};
const actsLayout = (key) => js(`(() => {
  const row = document.querySelector(${JSON.stringify(rowSel(key))});
  const rb = row.getBoundingClientRect();
  const shown = [...row.querySelectorAll('.pn-act, .pn-more')].filter((b) => getComputedStyle(b).opacity === '1').map((b) => b.getBoundingClientRect());
  const ttl = row.querySelector('.ttl'), tb = ttl.getBoundingClientRect(), textRight = tb.right - parseFloat(getComputedStyle(ttl).paddingRight);
  const st = row.querySelector('.top .st'), sb = st?.getBoundingClientRect();
  const hits = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  return {
    side: Math.round(document.getElementById('pinned').getBoundingClientRect().width),
    shown: shown.length, acts: row.querySelectorAll('.pn-act').length,
    inside: shown.every((b) => b.left >= rb.left && b.right <= rb.right && b.top >= rb.top && b.bottom <= rb.bottom),
    apart: shown.every((a, i) => shown.every((b, j) => i === j || !hits(a, b))),
    // On the first line, in its right corner (pinned.css): none reaches
    // the title's letters, and the last ends 6 px inside the row's edge.
    titleClear: shown.every((b) => b.bottom <= tb.top + 3),
    titleRoom: Math.round(textRight - tb.left),
    corner: Math.round(rb.right - parseFloat(getComputedStyle(row).borderRightWidth) - Math.max(...shown.map((b) => b.right))),
  };
})()`);
const headActs = await js("({ acts: document.querySelectorAll('#pinned .pn-ghead .pn-act, #pinned .pn-ghead .pn-acts').length, menu: [...document.querySelectorAll('#pinned .pn-ghead .pn-rowmenu .pn-ri')].map((i) => i.dataset.action) })");
check('a group header has no Snooze or Settle buttons, and its menu holds no move on the whole group (Rename…, Icon…, Ungroup… only)',
  headActs.acts === 0 && headActs.menu.length > 0 && headActs.menu.every((a) => !/snooze|settle|wake|unpin/.test(a)), headActs);
const members = await js("[...document.querySelectorAll('#pinned .pn-grows > .pn-row')].map((r) => r.dataset.key)");
const memberMenu = await js(`[...document.querySelector(${JSON.stringify(rowSel(members[0]))}).querySelectorAll('.pn-rowmenu .pn-ri')].map((i) => i.dataset.action + '=' + i.textContent.trim())`);
check('a member row\'s "⋯" menu still holds Move to group…, beside its own buttons\' moves', memberMenu.some((m) => /^group=Move to group…/.test(m)), memberMenu);
// sideAt sets the window to w and the sidebar to px (its own width when
// none), for the 256 px sidebar of a wide window, a 240 px one and the
// 200 px one under 900 px.
const sideAt = async ([w, px]) => {
  await page.size(w, 900);
  await js(`(document.getElementById('pinned').style.width = ${JSON.stringify(px ? px + 'px' : '')}, 0)`);
  await sleep(200);
};
const sides = [[1440, 0], [1440, 240], [760, 0]];
const memberActs = [];
for (const at of sides) {
  const w = at[1] || at[0];
  await sideAt(at);
  for (const key of members) {
    await hoverRow(key);
    memberActs.push({ w, key, ...(await actsLayout(key)) });
  }
  await hoverRow(members[0]);
  await page.shot(`groups-member-buttons-${w}.png`);
}
await sideAt([1440, 0]);
check('a hovered member row shows its Snooze and Settle beside its "⋯", inside its indented box, apart, in its first line\'s right corner and clear of its title, in the 256 px, 240 px and 200 px sidebar',
  memberActs.length === members.length * 3 && [256, 240, 200].every((px) => memberActs.some((l) => l.side === px)) && memberActs.every((l) => l.acts === 2 && l.shown === 3 && l.inside && l.apart && l.titleClear && l.corner === 6 && l.titleRoom > 0),
  memberActs.map(({ w, side, key, shown, inside, apart, titleClear, titleRoom, corner }) => ({ w, side, key: key.slice(-17, -7), shown, inside, apart, titleClear, titleRoom, corner })));

// ---------- a row's identity holds its thread ----------
// The press rule names a row by what it carries (page.js, slk.identity),
// its data-key among it, so two member rows with the same title in two
// groups are two controls. slk reorders the groups so the other one
// comes under the resting pointer: a click within 400 ms is refused.
await leaveAll();
await show(groups);
await unfoldAll();
await page.asReader("slk.pinned.view('thread')");
const twins = await js(`(() => {
  const t = document.createElement('template');
  t.innerHTML = ${JSON.stringify(groups)};
  const list = t.content.querySelector('.pn-list');
  const g1 = list.querySelector('.pn-group[data-group="1"]'), g2 = list.querySelector('.pn-group[data-group="2"]');
  const keep = (g) => { const rows = [...g.querySelectorAll('.pn-grows > .pn-row')].filter((r) => r.getAttribute('aria-current') !== 'true'); g.querySelectorAll('.pn-grows > .pn-row').forEach((r) => r !== rows[0] && r.remove()); return rows[0]; };
  const r1 = keep(g1), r2 = keep(g2);
  const twin = r1.cloneNode(true);
  for (const k of ['key', 'channel', 'thread']) twin.dataset[k] = r2.dataset[k];
  twin.dataset.group = '2';
  r2.replaceWith(twin);
  for (const g of [g1, g2]) { const c = g.querySelector('.pn-ghead .pn-count'); if (c) c.textContent = '1'; }
  list.prepend(g2);
  list.prepend(g1);
  const a = t.innerHTML;
  list.prepend(g2);
  return { a, b: t.innerHTML, k1: r1.dataset.key, k2: twin.dataset.key, title: r1.title };
})()`);
const twinShown = await show(twins.a);
const twinIds = await js(`[${JSON.stringify(twins.k1)}, ${JSON.stringify(twins.k2)}].map((k) => slk.identity(document.querySelector('#pinned .pn-row[data-key="' + k + '"]')))`);
check('the press rule\'s identity of a row holds its thread\'s key, so two rows with the same title are two controls',
  twinIds.every((id, i) => id.includes(`key=${[twins.k1, twins.k2][i]}`)) && twinIds[0] !== twinIds[1], twinIds);
const twinPt = await pointAt(rowSel(twins.k1));
const twinSwapped = `(() => { const a = document.querySelector('${rowSel(twins.k1)}'), b = document.querySelector('${rowSel(twins.k2)}'); return !!a && !!b && !!(b.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING); })()`;
const twinBefore = { shown: twinShown, order: (await pageOrder()).slice(0, 6), pt: twinPt, under: await js(`document.elementFromPoint(${twinPt[0]}, ${twinPt[1]})?.closest('.pn-row')?.dataset.key || ''`) };
const twinSoon = await pressAfter(twinPt, twins.b, 80, twinSwapped);
check(`two member rows titled "${twins.title}" in two groups swap places under the resting pointer: a click about 80 ms after is refused and opens nothing`,
  twinSoon.under === twins.k2 && twinSoon.waits > 300 && twinSoon.after < 380 && !twinSoon.opened.length && /The page moved/.test(twinSoon.toast), { twinBefore, twinSoon, k1: twins.k1, k2: twins.k2 });
await show(twins.a);
const twinLate = await pressAfter(twinPt, twins.b, 600, twinSwapped);
check('a click 600 ms after the swap opens the row now under the pointer', twinLate.opened.length === 1 && twinLate.opened[0] === twins.k2, twinLate);

// A row leaves its group and lands, ungrouped, where the pointer rests.
await show(groups);
await unfoldAll();
const left = await js(`(() => {
  const t = document.createElement('template');
  t.innerHTML = ${JSON.stringify(groups)};
  const list = t.content.querySelector('.pn-list');
  const g2 = list.querySelector('.pn-group[data-group="2"]');
  const m = g2.querySelector('.pn-grows > .pn-row');
  const at = [...list.children].find((e) => e.matches('.pn-row') && list.querySelector('.pn-group[data-group="2"]').compareDocumentPosition(e) & Node.DOCUMENT_POSITION_PRECEDING && e.getAttribute('aria-current') !== 'true');
  m.remove();
  delete m.dataset.group;
  const c = g2.querySelector('.pn-ghead .pn-count');
  if (c) c.textContent = String(g2.querySelectorAll('.pn-grows > .pn-row').length);
  list.insertBefore(m, at);
  return { html: t.innerHTML, m: m.dataset.key, at: at.dataset.key };
})()`);
const leftPt = await pointAt(rowSel(left.at));
const leftDrawn = `!!document.querySelector('#pinned .pn-list > .pn-row[data-key="${left.m}"]')`;
const leftSoon = await pressAfter(leftPt, left.html, 80, leftDrawn);
check('a row that leaves its group and lands, ungrouped, where the pointer rests: a click about 80 ms after is refused and opens nothing',
  leftSoon.under === left.m && leftSoon.waits > 300 && leftSoon.after < 380 && !leftSoon.opened.length && /The page moved/.test(leftSoon.toast), { left: { m: left.m, at: left.at }, leftSoon });
await show(groups);
await unfoldAll();
const leftLate = await pressAfter(leftPt, left.html, 600, leftDrawn);
check('a click 600 ms after it opens that row', leftLate.opened.length === 1 && leftLate.opened[0] === left.m, leftLate);
await show(groups);

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=sidebar
