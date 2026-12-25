// Menus and lists that slk draws again while they are open (slk.rows,
// page.js): for every one, the keyboard is put on a row, and slk draws the
// list again with its rows reordered, with a row added above it, and with
// its row gone. The keyboard stays on its row while it is drawn; once it
// is gone, no row is the keyboard's, Enter sends nothing, and the next
// move lands on a row. The lists are the page's own registry
// (slk.rows.lists): one added later fails here until it has a case.
// Run on lib.mjs's stub and headless Chrome; every name is invented.
//
//   node tools/pagetest/rows.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, esc, fixture, unreadable } from './lib.mjs';

const fx = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const merged = (name) => fx('merged', 'nothread', name);
const quiet = (name) => fx('threadstate', 'quiet', `${name}.html`);
const HASH = '<span class="g" aria-hidden="true">#</span>';

// ---------- what slk shows ----------
const pin = (i, key, who, text) => `<div class="prow" role="button" data-i="${i}" data-key="${key}" data-href="" data-fold="${esc((who + ' ' + text).toLowerCase())}"><div class="where"><span class="when">Today</span></div><div class="who">${esc(who)}</div><div class="body"><p>${esc(text)}</p></div></div>`;
const base = {
  workspaces: '<div class="wss">' + [['T1', 'Tidewater Bikes', 'TB'], ['T2', 'Harbor Loop Co-op', 'HL'], ['T3', 'Pier Nine', 'PN'], ['T4', 'Dock Four', 'DF']]
    .map(([id, name, ini], i) => `<button type="button" class="wsrow" tabindex="-1" data-team="${id}" data-key="${i + 1}"${id === 'T1' ? ' aria-current="true"' : ''}><span class="ini" aria-hidden="true">${ini}</span><span class="nm">${esc(name)}</span><kbd>${i + 1}</kbd></button>`).join('') + '</div>',
  presence: fx('presence', 'active.html'),
  shortcuts: fx('apps', 'shortcuts.html'),
  marks: '<div data-team="T1" data-listed>' + [['a', 'Nadia Brook', 'The dock opens at nine.'], ['b', 'Owen Pike', 'Bike racks are in.'], ['c', 'Rafa Linde', 'Signs go up Friday.'], ['d', 'Ines Okafor', 'Kiosk copy is final.']]
    .map(([l, who, text], i) => `<i data-letter="${l}" data-where="#kiosk-app" data-author="${esc(who)}" data-at="T1 C1/ ${i + 1}.0">${esc(text)}</i>`).join('') + '</div>',
  pins: '<div class="pins" data-team="T1" data-channel="C1" data-name="kiosk-app" data-tab="false" data-pane="false">'
    + '<section class="plist" data-list="pins" data-state="ready"><h3 class="phead">Pins <span class="pcount">4</span></h3><div class="prows">'
    + [['1.0', 'Nadia Brook', 'The dock opens at nine.'], ['2.0', 'Owen Pike', 'Bike racks are in.'], ['3.0', 'Rafa Linde', 'Signs go up Friday.'], ['4.0', 'Ines Okafor', 'Kiosk copy is final.']].map(([k, who, text], i) => pin(i, k, who, text)).join('')
    + '</div></section><section class="plist" data-list="bookmarks" data-state="ready"><h3 class="phead">Bookmarks <span class="pcount">0</span></h3><p class="pempty">No bookmarks here.</p><div class="prows"></div></section></div>',
  hidden: '<div data-team="T1">' + [['U2', 'Rowan Ashby (U2)'], ['U3', 'Owen Pike (U3)'], ['U4', 'Rafa Linde (U4)'], ['U5', 'Ada Moss (U5)']]
    .map(([a, who]) => `<i data-author="${a}" data-channel="" data-who="${esc(who)}" data-where="everywhere"></i>`).join('') + '</div>',
  'view-drafts': fx('views', 'view-drafts.html'),
  'view-activity': fx('views', 'view-activity.html'),
  'view-threads': fx('views', 'view-threads.html'),
  'view-apphome': fx('apps', 'apphome.html'),
  inbox: fx('inbox', 'inbox.html'),
  pinned: fx('pinned', 'day.html'),
  session: fx('session', 'following', 'session.html'),
  // Four rules of Folded messages, three of which fold messages in the
  // thread of fixture/foldlist (TestFoldListFixtures).
  'fold-rules': fx('foldlist', 'rules-4.html'),
};
// The answers to a field's search, by the field's GET: four rows each.
const names = ['launches', 'field-ops', 'kiosk-app', 'dock-four'];
const answers = {
  jump: () => ({ team: 'T1', rows: names.map((n) => ({ id: `C-${n}`, group: 'rest', unread: false, html: `${HASH}<span class="nm">${n}</span>` })) }),
  forward: () => ({ rows: names.map((n) => ({ id: `C-${n}`, group: 'rest', unread: false, name: `#${n}`, html: `${HASH}<span class="nm">${n}</span>` })) }),
  people: () => ({ team: 'T1', rows: ['Nadia Brook', 'Owen Pike', 'Rafa Linde', 'Ada Moss'].map((n) => ({ id: `U-${n.split(' ')[0]}`, name: n, html: `<span class="nm">${esc(n)}</span>` })) }),
  emoji: () => ({ used: 0, emoji: ['bike', 'coffee', 'zap', 'eyes'].map((n) => ({ name: n, react: n, html: `<b>${n}</b>` })) }),
  complete: () => ['Nadia Brook', 'Owen Pike', 'Rafa Linde', 'Ada Moss'].map((n) => ({ name: n, insert: `@${n} `, glyph: '@' })),
};
const state = { view: '', session: false, folds: false, html: { ...base }, json: {}, gens: {}, outcomes: [] };
// folded is the thread whose messages the rules fold, as slk draws it.
const folded = (name) => fx('foldlist', `${name}.html`);
const gen = (n) => `<i data-team="T1" data-box="channel" data-gen="${state.gens[n] || 0}" data-wait="300"></i>`;
const parts = {
  list: () => (state.view ? fx('views', `list-${state.view === 'apphome' ? 'channel' : state.view}.html`) : merged('list.html')),
  'channel-head': () => (state.view ? '<div class="head-in" data-title="slk"><span class="chan">slk</span></div>' : merged('channel-head.html')),
  channel: () => (state.view ? `<div class="msgs" data-team="" data-thread=""><p class="empty">slk is showing ${state.view}.</p></div>` : merged('channel.html')),
  'channel-box': () => (state.view ? '<div data-thread=""></div>' : merged('channel-box.html')),
  head: () => (state.folds ? folded('head') : state.session ? quiet('head') : merged('head.html')),
  thread: () => (state.folds ? folded('thread-RDC_S') : state.session ? quiet('thread') : merged('thread.html')),
  box: () => (state.folds ? `<div data-team="T0HARBOR" data-thread="${folded('thread-state').match(/data-thread="([^"]*)"/)[1]}" data-draft="" data-hold="" data-acks="" data-blocked="" data-also="Also send to #dock-scheduler"></div>` : state.session ? quiet('box') : merged('box.html')),
  'thread-state': () => (state.folds ? folded('thread-state') : state.session ? fx('session', 'following', 'thread-state.html') : ''),
  session: () => (state.session ? state.html.session : ''),
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>',
  commands: () => '<div data-workspace="Tidewater Bikes"><i data-col="channel" data-place="T1 C1/" data-where="in #kiosk-app"></i></div>',
  workspaces: () => state.html.workspaces,
  presence: () => state.html.presence,
  shortcuts: () => state.html.shortcuts,
  marks: () => state.html.marks,
  pins: () => state.html.pins,
  hidden: () => state.html.hidden,
  'fold-rules': () => state.html['fold-rules'],
  inbox: () => state.html.inbox,
  pinned: () => state.html.pinned,
  'view-drafts': () => (state.view === 'drafts' ? state.html['view-drafts'] : ''),
  'view-activity': () => (state.view === 'activity' ? state.html['view-activity'] : ''),
  'view-threads': () => (state.view === 'threads' ? state.html['view-threads'] : ''),
  'view-apphome': () => (state.view === 'apphome' ? state.html['view-apphome'] : ''),
  jump: () => gen('jump'),
  forward: () => gen('forward'),
  people: () => gen('people'),
  emoji: () => gen('emoji'),
  complete: () => gen('complete'),
};
// What slk feeds a field's list on its open, and the part that says so.
const feeds = { 'emoji-list': 'emoji', 'people-list': 'people', 'jump-list': 'jump', 'forward-list': 'forward', 'complete-list': 'complete' };
// What slk reads again for a list on its open.
const reads = { 'pins-list': 'pins', 'marks-list': 'marks', 'hidden-list': 'hidden', 'shortcut-list': 'shortcuts' };
const housekeeping = new Set([...Object.keys(feeds), 'look', 'draft', 'draft-preview', 'presence-open', 'shortcut-list', 'marks-list', 'pins-list', 'hidden-list']);

const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
    if (b.type === 'presence-open') return;
    if (feeds[b.type]) state.gens[feeds[b.type]] = (state.gens[feeds[b.type]] || 0) + 1;
    // Every action is refused, so nothing it did outlives its case.
    state.outcomes.push([b.id, housekeeping.has(b.type) ? 'done' : 'refused', 'The check refused it.']);
    s.push('outcomes', ...[feeds[b.type], reads[b.type]].filter(Boolean));
  },
  other(name, req, res) {
    const kind = new URL(name, 'http://x/').pathname.slice(1);
    if (!answers[kind]) return false;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(state.json[kind] || answers[kind]()));
    return true;
  },
});

const page = await browser({ width: 1440, height: 900 });
await page.open(s.url);
const { js } = page;
const until = async (fn, ms = 3000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await sleep(40);
  }
  return false;
};
await until(() => js("!!document.querySelector('#channel article.msg') && !!document.querySelector('#list .lrow')"));
const MSG = await js("[...document.querySelectorAll('#channel article.msg')].at(-1).id");
const selectMsg = () => page.asReader(`(() => { const el = document.getElementById('${MSG}'); slk.focusColumn?.(el.closest('.stream-in')); select(el); el.scrollIntoView({ block: 'center' }); document.activeElement?.blur?.(); slk.keyline(); })()`);
const showView = async (view) => {
  state.view = view;
  s.push('list', 'channel-head', 'channel', 'channel-box', `view-${view}`);
  await until(() => js(`!!document.querySelector('.vin .vw[data-view="${view}"] .vrow')`));
  // slk showed the view over where the keys were: he goes on.
  await page.endHold();
  await page.asReader("(slk.list?.leave(), slk.focusColumn(document.getElementById('channel')), slk.keyline())");
};
const acting = (from) => s.posts.slice(from).filter((p) => !housekeeping.has(p.type));

// Each list: how it opens, where its rows come from (a part, whose rows
// are `row` with what they are in `attr`, or a field's answers, whose
// rows carry it in `field`), and what Enter on its row does that is not
// a post (did).
const cases = {
  presence: { mark: '.me-menu .me-row.at', open: () => page.click('#list .me-pick'), part: 'presence', row: '.me-row', attr: 'data-label' },
  workspaces: { mark: '.ws-rows .wsrow.at', open: () => page.click('#list .ws-pick'), part: 'workspaces', row: '.wsrow', attr: 'data-team' },
  commands: {
    mark: '.cmd-menu .cmd-item.at',
    open: async () => {
      await page.asReader("document.querySelector('#chan-head .cmd-more').click()");
      await until(() => js("[...document.querySelectorAll('.cmd-menu .cmd-item')].some((b) => b.textContent.startsWith('Show hidden people'))"));
      await page.asReader("[...document.querySelectorAll('.cmd-menu .cmd-item')].find((b) => b.textContent.startsWith('Show hidden people')).click()");
      s.push('hidden');
    },
    // The menu's row is the rule: who, and where ('' for everywhere).
    part: 'hidden', row: 'i', attr: 'data-author', pageAttr: 'data-k', partValue: (k) => k.split(' ')[0],
  },
  shortcuts: {
    mark: '.sc-row.at',
    open: async () => {
      await selectMsg();
      await page.key('.');
    },
    part: 'shortcuts', row: '.sc-row', attr: 'data-action',
  },
  marks: { mark: '.marks-row.at', open: () => page.asReader('slk.marksList.open()'), part: 'marks', row: 'i', attr: 'data-letter' },
  pins: {
    mark: '.prow.at',
    open: async () => {
      await selectMsg();
      await page.key('p');
    },
    part: 'pins', row: '.prow', attr: 'data-key',
  },
  'view drafts': { mark: '.vin .vrow.at', view: 'drafts', part: 'view-drafts', row: '.vrow', attr: 'data-key' },
  'view activity': { mark: '.vin .vrow.at', view: 'activity', part: 'view-activity', row: '.vrow', attr: 'data-key' },
  'view threads': { mark: '.vin .vrow.at', view: 'threads', part: 'view-threads', row: '.vrow', attr: 'data-key' },
  'view apphome': { mark: '.vin .vrow.at', view: 'apphome', part: 'view-apphome', row: '.vrow', attr: 'data-key' },
  // The Inbox, a view of the page's own (inbox.js), opened as the reader
  // opens it.
  'view inbox': {
    mark: '.ilist .irow.at',
    open: () => page.asReader("(slk.list?.leave(), slk.ownViews.inbox(), slk.focusColumn(document.getElementById('channel')))"),
    part: 'inbox', row: '.irow', attr: 'data-key',
  },
  jump: { mark: '.jump-shade .jump-row.at', open: () => page.key('p', { ctrl: true }), get: 'jump', field: 'id', attr: 'data-id' },
  forward: {
    mark: '.forward-shade .jump-row.at',
    open: async () => {
      await selectMsg();
      await page.asReader('slk.forward.open(slk.target.message?.() || slk.selected())');
    },
    get: 'forward', field: 'id', attr: 'data-id',
    did: () => js("slk.ask.current()?.kind === 'forward-ask'"),
  },
  'new-message': { mark: '.pick-shade .jump-row.at', open: () => page.key('n', { ctrl: true }), get: 'people', field: 'id', attr: 'data-id' },
  emoji: {
    mark: '#emoji-picker .grid button.at',
    open: async () => {
      await selectMsg();
      await page.key('r');
    },
    get: 'emoji', field: 'name', attr: 'data-name', move: 'ArrowRight',
  },
  complete: {
    mark: '.complete .row.at',
    open: async () => {
      await page.asReader("document.querySelector('#col-chan textarea').focus()");
      await page.type('@');
    },
    get: 'complete', field: 'insert', attr: 'data-k', box: '#col-chan textarea',
    did: async () => (await js("document.querySelector('#col-chan textarea').value")) !== '@',
  },
  // The pinned threads' sidebar (pinned.js), its keyboard put on its
  // first thread as h at the list's edge puts it, and its two menus,
  // opened on that thread: w, and its "…". The t3 look's only.
  // Its keyboard is outside the place the keys hold on: once its row is
  // gone the keys do not hold (docs/fork.md, "The sidebar on the page").
  pinned: { t3: true, mark: '#pinned .pn-stop.at', open: () => enterPinned(), part: 'pinned', row: '.pn-row', attr: 'data-key' },
  'pinned snooze': {
    t3: true,
    mark: '.pn-menu[data-menu="snooze"] .pn-si.at',
    open: async () => {
      await enterPinned();
      await page.key('w');
    },
    part: 'pinned', row: '.pn-si', attr: 'data-until',
  },
  'pinned row menu': {
    t3: true,
    mark: '.pn-menu[data-menu="row"] .pn-ri.at',
    open: async () => {
      await enterPinned();
      await page.asReader("document.querySelector('#pinned .pn-row .pn-more').click()");
    },
    part: 'pinned', row: '.pn-ri', attr: 'data-action',
  },
  // The sessions list (stage 2), opened from the sessions line of a
  // sidebar with three Claude Code sessions (fixture/follow/many).
  'pinned sessions': {
    t3: true,
    mark: '.pn-menu[data-menu="sessions"] .pn-sr.at',
    open: async () => {
      state.html.pinned = fx('follow', 'many', 'pinned.html');
      s.push('pinned');
      await until(() => js("!!document.querySelector('#pinned .pn-sessline')"));
      await page.asReader("(slk.pinnedList.enter('nav:sessions'), slk.keyline())");
      await page.key('Enter');
    },
    part: 'pinned', row: '.pn-sr', attr: 'data-key',
  },
  // A thread's group menu (T), on a thread in neither of the two groups
  // of fixture/pinned/groups.html: its rows are slk's list of groups.
  'pinned groups': {
    t3: true,
    mark: '.pn-menu[data-menu="groups"] .pn-ri.at',
    open: async () => {
      state.html.pinned = fx('pinned', 'groups.html');
      s.push('pinned');
      await until(() => js("!!document.querySelector('#pinned .pn-ghead')"));
      await page.asReader("(slk.pinnedList.enter(document.querySelector('#pinned .pn-row:not([data-group])').dataset.key), slk.keyline())");
      await page.key('T');
    },
    part: 'pinned', row: '.pn-gi', attr: 'data-group',
  },
  // A group's menu (T on its header): Rename…, Icon…, Ungroup….
  'pinned group menu': {
    t3: true,
    mark: '.pn-menu[data-menu="group"] .pn-ri.at',
    open: async () => {
      state.html.pinned = fx('pinned', 'groups.html');
      s.push('pinned');
      await until(() => js("!!document.querySelector('#pinned .pn-ghead')"));
      await page.asReader("(slk.pinnedList.enter(document.querySelector('#pinned .pn-ghead').dataset.key), slk.keyline())");
      await page.key('T');
    },
    part: 'pinned', row: '.pn-ghead .pn-ri', attr: 'data-action',
  },
  // The Claude Code panel's option menus (session.js), on a thread whose
  // session follows it (fixture/session/following): m in the panel opens
  // the model menu, whose items slk draws in the session part.
  'session options': {
    t3: true,
    mark: '.sp-menu .sp-oi.at',
    open: async () => {
      await page.asReader("slk.pinned.view('thread')");
      state.session = true;
      state.html.pinned = fx('session', 'following', 'pinned.html');
      s.push('head', 'thread', 'box', 'pinned', 'thread-state', 'session');
      await until(() => js("!!document.querySelector('#session .sp-opts')"));
      await sleep(250);
      // slk showed another thread where the keys were: he goes on.
      await page.endHold();
      await page.asReader('(slk.session.leave(), slk.pinnedList.leave(), slk.list.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)');
      await page.key('l');
      await page.key('m');
    },
    part: 'session', row: '.sp-optmenu[data-option="model"] .sp-oi', attr: 'data-value', move: 'j',
  },
  // The two lists of Folded messages' rules, whose rows are slk's rules
  // (the fold-rules part). All rules (foldall.js) lists every one. The
  // count's list (foldlist.js) lists those that fold in the thread slk
  // shows, opened by a press on the header's count: a rule added to the
  // part that folds nothing there adds no row to it.
  'fold-all': { mark: '.fa-list .fa-row.at', open: () => page.asReader('slk.foldall.open()'), part: 'fold-rules', row: '.fr', attr: 'data-id', pageAttr: 'data-rule' },
  'fold-list': {
    mark: '.fl-list .fl-row.at',
    open: async () => {
      state.folds = true;
      s.push('head', 'thread', 'box', 'thread-state');
      await until(() => js("!!document.querySelector('#head .fm-part')?.getClientRects().length"));
      await sleep(250);
      // slk showed a thread where the keys were: he goes on.
      await page.endHold();
      await page.click('#head .fm-part');
    },
    part: 'fold-rules', row: '.fr', attr: 'data-id', pageAttr: 'data-rule',
  },
};
// Lists nothing draws again while they are open, with the reason.
const once = {
  more: 'More draws its rows once per open and per view: no part redraws them while it is open',
  palette: 'the list of actions asks what can run once, as it opens, and draws its rows again only for what the reader types: no part redraws them while it is open',
};
// Lists whose redraws another check holds, with where. Settings builds
// its stops from slk's two answers (the themes and the settings), not
// from a part, and puts the cursor on the tile that took a removed
// theme's place, where a list here leaves the keyboard on no row.
const elsewhere = { settings: 'settings.mjs holds where the cursor is after a theme is added, after one is removed and after the fold of broken files opens, and that a read with no act of his leaves the list where it was' };

// enterPinned shows the sidebar and puts the keyboard on its first thread.
async function enterPinned() {
  await until(() => js("!!document.querySelector('#pinned .pn-row')"));
  await page.asReader("(slk.pinnedList.enter(document.querySelector('#pinned .pn-row').dataset.key), slk.keyline())");
}
const t3 = (await js('document.documentElement.dataset.look')) === 't3';

const registered = await js('(slk.rows?.lists || []).map((l) => l.name)');
check('every list that keeps the keyboard\'s row has a case here, or says why it needs none', registered.length >= 16 && registered.every((n) => cases[n] || once[n] || elsewhere[n]),
  { missing: registered.filter((n) => !cases[n] && !once[n] && !elsewhere[n]) });

// kbOf is where the list's keyboard is. Pages older than slk.rows (for
// the run before a fix, PAGE_TEST_ASSETS) are read by their marked row.
const kbOf = (name, attr) => js(`(() => {
  const l = slk.rows?.lists.find((x) => x.name === ${JSON.stringify(name)});
  const el = l ? l.el() : document.querySelector(${JSON.stringify(cases[name].mark || '')});
  return { key: l ? l.key() : el ? 'marked' : null, el: !!el, at: !!el && el.classList.contains('at'), attr: el?.getAttribute(${JSON.stringify(attr)}) ?? null };
})()`);

// change rewrites a part's rows in the page's own parser: reversed in
// each parent, a new row (a copy of the first, as another thing) above
// them, or the row whose attr is value gone.
const change = (html, c, op, value) => js(`(() => {
  const t = document.createElement('template');
  t.innerHTML = ${JSON.stringify(html)};
  const rows = [...t.content.querySelectorAll(${JSON.stringify(c.row)})];
  const op = ${JSON.stringify(op)};
  if (op === 'reorder') for (const p of new Set(rows.map((r) => r.parentElement))) for (const r of rows.filter((x) => x.parentElement === p).reverse()) p.append(r);
  if (op === 'add') { const n = rows[0].cloneNode(true); n.setAttribute(${JSON.stringify(c.attr)}, 'new-row'); rows[0].before(n); }
  if (op === 'remove') rows.find((r) => r.getAttribute(${JSON.stringify(c.attr)}) === ${JSON.stringify(value)})?.remove();
  return t.innerHTML;
})()`);
const changeJSON = (rows, c, op, value) => {
  if (op === 'reorder') return [...rows].reverse();
  if (op === 'add') return [{ ...rows[0], [c.field]: 'new-row', ...(c.field === 'insert' ? { name: 'new-row' } : {}) }, ...rows];
  return rows.filter((r) => r[c.field] !== value);
};
const listOf = (got) => (Array.isArray(got) ? got : got.rows || got.emoji);
const withList = (got, rows) => (Array.isArray(got) ? rows : got.rows ? { ...got, rows } : { ...got, emoji: rows });

const closeAll = async () => {
  await page.endHold(); // a hold takes the Esc that would close a layer
  for (let i = 0; i < 3; i++) {
    await page.key('Escape');
    await sleep(60);
  }
  await page.endHold();
  await page.asReader("(document.activeElement?.blur?.(), slk.list?.leave(), document.querySelector('#col-chan textarea').value = '', frameEl.classList.contains('covered') && slk.cover(null))");
  // The frame's view back to its first, the Slack view.
  if (await js("frameEl.dataset.view !== 'slack' || slk.pinnedList.active()")) await page.asReader("(slk.pinnedList.leave(), slk.pinned.view('slack'))");
  if (state.view) {
    state.view = '';
    s.push('list', 'channel-head', 'channel', 'channel-box', 'view-drafts', 'view-activity', 'view-threads', 'view-apphome');
    await until(() => js("!document.querySelector('.vin .vw') && !!document.querySelector('#channel article.msg')"));
  }
  if (state.session) {
    state.session = false;
    s.push('head', 'thread', 'box', 'thread-state', 'session');
    await until(() => js("!document.querySelector('#session .sp-opts')"));
  }
  if (state.folds) {
    state.folds = false;
    s.push('head', 'thread', 'box', 'thread-state');
    await until(() => js("!document.querySelector('#head .fm-part')"));
  }
  await sleep(150);
  // slk taking the view away moved the keys: he goes on.
  await page.endHold();
};

for (const [name, c] of Object.entries(cases)) {
  // The slk look draws no pinned sidebar (pinned.mjs checks it).
  if (c.t3 && !t3) {
    check(`${name}: the slk look draws no pinned sidebar, so the list cannot open`, !(await js('slk.pinnedList.shown()')));
    continue;
  }
  for (const op of ['reorder', 'add', 'remove']) {
    state.html = { ...base };
    state.json = {};
    if (c.view) await showView(c.view);
    else await c.open();
    const move = c.move || 'ArrowDown';
    // The keyboard goes to a row past the first.
    await until(async () => (await kbOf(name, c.pageAttr || c.attr)).el, 1500);
    if (!(await kbOf(name, c.pageAttr || c.attr)).el) await page.key(move);
    await page.key(move);
    await sleep(100);
    const was = await kbOf(name, c.pageAttr || c.attr);
    // The keyboard's row, small print too, reads at 4.5:1.
    if (op === 'reorder') {
      const quiet = await js(`(() => {
        const l = slk.rows?.lists.find((x) => x.name === ${JSON.stringify(name)});
        const el = l ? l.el() : document.querySelector(${JSON.stringify(c.mark || '')});
        if (!el) return null;
        el.dataset.readCheck = '1';
        const q = ${unreadable('[data-read-check]')};
        delete el.dataset.readCheck;
        return q;
      })()`);
      check(`${name}: the keyboard's row reads at 4.5:1`, Array.isArray(quiet) && !quiet.length, quiet);
    }
    // slk draws the list again.
    if (c.part) {
      state.html[c.part] = await change(state.html[c.part], c, op, c.partValue ? c.partValue(was.attr || '') : was.attr);
      s.push(c.part);
    } else {
      state.json[c.get] = withList(answers[c.get](), changeJSON(listOf(answers[c.get]()), c, op, was.attr));
      state.gens[c.get] = (state.gens[c.get] || 0) + 1;
      s.push(c.get);
    }
    await sleep(400);
    const now = await kbOf(name, c.pageAttr || c.attr);
    if (op !== 'remove') {
      check(`${name}: a redraw that ${op === 'add' ? 'adds a row above' : 'reorders the rows'} keeps the keyboard on its row`,
        was.el && was.attr && now.el && now.at && now.attr === was.attr && now.key === was.key, { was, now });
    } else {
      const from = s.posts.length;
      const marked = await js(`document.querySelectorAll(${JSON.stringify(c.view ? '.vin .vrow.at' : '.at')}).length`);
      await page.key('Enter');
      await sleep(300);
      const sent = acting(from);
      const did = c.did ? await c.did() : false;
      // slk took the keyboard's row away: the page says nothing of it,
      // and the keyboard is on no row until his next move.
      const said = await js("document.body.innerText.match(/Keys held|on its own/g) || []");
      await page.key(move);
      await sleep(100);
      const after = await kbOf(name, c.pageAttr || c.attr);
      check(`${name}: once its row is gone, no row is the keyboard's, the page says nothing of slk moving, Enter does nothing, and the next move lands on a row`,
        was.el && !now.el && now.key === null && !said.length && !sent.length && !did && after.el, { was, now, said, marked, sent, did, after });
    }
    await closeAll();
  }
}

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
