// Every menu closes on a click outside it, however it was opened: each
// layer of rank menu (but those drawn in their place, inPlace), opened by
// the mouse and by its key where it has both, then one click on each kind
// of place outside it (a button and a message's text in the channel, the
// channel list, empty ground outside the columns, another row of the
// sidebar, the sidebar's empty space, a message in the thread, the reply
// box, and beside a pinned thread the Claude Code panel's text and box).
// The click closes the menu and does nothing else: nothing is sent, no
// message is selected, no field takes the cursor, no other layer opens
// and the view stays. Then, for each way a menu opens: a second click on
// what opened it closes it, and Esc closes it and sends nothing. The
// cells are written beside the screenshots (menus-outside.json). The
// other kinds of layer (panels, questions, fields) are layers-outside's.
// Invented content.
//
//   node tools/pagetest/menus-outside.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import path from 'node:path';
import { check, done, deadlineIn, sleep, shots, fixture } from './lib.mjs';
import { P, page, js, s, state, until, isOpen, sel, press, landed, closeAll, enterPinned, t3 } from './layers/setup.mjs';

deadlineIn(1_500_000);
const only = process.env.MENU ? process.env.MENU.split(',') : null;

// The thread has, from the start, one message a rule of Folded messages
// folds, so its header has the count that the list of the rules there
// opens from (fixture/foldlist: the rule "Deploy notices" and a message
// it folds).
const foldRule = fs.readFileSync(fixture('foldlist', 'rules-4.html'), 'utf8').match(/<div class="fr" data-id="7b20d4a1".*?<\/div>/)[0];
const foldedMsg = fs.readFileSync(fixture('foldlist', 'thread-RDC_S.html'), 'utf8').match(/<article class="msg" id="m-1797259800\.000100".*?<\/article>/s)[0];
state.foldRules = `<div class="frs" data-team="T1">${foldRule}</div>`;
state.extra = { ...state.extra, thread: foldedMsg };
s.push('thread', 'fold-rules');
await until(() => js("!!document.querySelector('#head .fm-part')?.getClientRects().length"));

// The menus the page has: its layers of rank menu not drawn in place.
const menus = await js('slk.layers.filter((l) => l.rank === slk.rank.menu && !l.inPlace).map((l) => l.name)');

const row1 = '#pinned .pn-row';
const showPinned = async (file, has) => {
  state.pinned = fs.readFileSync(fixture(...file), 'utf8');
  s.push('pinned');
  await until(() => js(`!!document.querySelector(${JSON.stringify(has)})`));
};
const sessions = () => showPinned(['follow', 'many', 'pinned.html'], '#pinned .pn-sessline');
const groups = () => showPinned(['pinned', 'groups.html'], '#pinned .pn-ghead');
// hoverMessage puts the mouse on the selected message: a message's bar is
// drawn on the one under the mouse.
const barOf = (action) => `[id="m-${P}"] > .acts button[data-action="${action}"]`;
const hoverMessage = async (action) => {
  await sel(`m-${P}`);
  const on = await js(`ptOn('[id="m-${P}"] .body')`);
  if (on) await page.mouse(on[0], on[1], false);
  await until(() => js(`!!document.querySelector(${JSON.stringify(barOf(action))})`), 600);
};
const click = async (selector) => { await page.click(selector); await landed(); };
const moreRows = () => until(() => js("!!document.querySelector('#more-menu button kbd')"));
const item = (menu, action) => click(`.pn-menu[data-menu="${menu}"] .pn-ri[data-action="${action}"]`);
// Each menu and the ways the reader opens it. prep puts the page where
// he opens it from; open is his act that opens it; opener is what a
// second click of the mouse lands on; panel has the frame show the
// pinned thread with the Claude Code panel beside it.
const ways = {
  more: {
    mouse: { prep: () => hoverMessage('more'), opener: barOf('more'), open: async () => { await click(barOf('more')); await moreRows(); } },
    key: { prep: () => sel(`m-${P}`), open: async () => { await press('M'); await moreRows(); } },
  },
  react: {
    mouse: { prep: () => hoverMessage('react'), opener: barOf('react'), open: () => click(barOf('react')) },
    key: { prep: () => sel(`m-${P}`), open: () => press('r') },
  },
  commands: { mouse: { prep: () => sel(`m-${P}`), opener: '#head .cmd-more', open: () => click('#head .cmd-more') } },
  workspaces: { mouse: { opener: '#list .ws-pick', open: () => click('#list .ws-pick') } },
  presence: {
    mouse: { opener: '#list .me-pick', open: () => click('#list .me-pick') },
    key: { prep: () => sel(`m-${P}`), open: () => press('Ctrl+S') },
  },
  'pinned-snooze': {
    mouse: { opener: `${row1} .pn-act[data-act="snooze"]`, open: () => click(`${row1} .pn-act[data-act="snooze"]`) },
    key: { prep: enterPinned, open: () => press('w') },
  },
  'pinned-row': {
    mouse: { opener: `${row1} .pn-more`, open: () => click(`${row1} .pn-more`) },
    'mouse, beside the Claude Code panel': { panel: true, opener: `${row1} .pn-more`, open: () => click(`${row1} .pn-more`) },
  },
  'pinned-sessions': {
    mouse: { prep: sessions, opener: '#pinned .pn-sessline', open: () => click('#pinned .pn-sessline') },
    key: { prep: async () => { await sessions(); await page.asReader("(slk.pinnedList.enter('nav:sessions'), slk.keyline())"); }, open: () => press('Enter') },
  },
  'pinned-groups': {
    mouse: { prep: () => click(`${row1} .pn-more`), open: () => item('row', 'group') },
    key: { prep: enterPinned, open: () => press('T') },
  },
  'pinned-group': {
    mouse: { prep: groups, opener: '#pinned .pn-ghead .pn-more', open: () => click('#pinned .pn-ghead .pn-more') },
    key: { prep: async () => { await groups(); await page.asReader("(slk.pinnedList.enter(document.querySelector('#pinned .pn-ghead').dataset.key), slk.keyline())"); }, open: () => press('T') },
  },
  'pinned-field': {
    mouse: { prep: async () => { await click(`${row1} .pn-more`); await item('row', 'group'); }, open: () => item('groups', 'new') },
    // A key on the row within 400 ms of the field giving the keys back
    // to it is refused ("The field just closed. Look, then press
    // again."): he presses again.
    key: { prep: async () => { await enterPinned(); await press('T'); if (!(await until(() => isOpen('pinned-groups'), 500))) await press('T'); }, open: () => press('Enter') },
  },
  // The list of the rules that fold messages in the thread (foldlist.js):
  // a press on the header's count. No key opens it.
  'fold-list': { mouse: { opener: '#head .fm-part', open: () => click('#head .fm-part') } },
  'session-option': {
    mouse: { panel: true, opener: '.sp-panel .sp-opt', open: () => click('.sp-panel .sp-opt') },
    key: { panel: true, prep: async () => { await page.asReader('slk.session.enter()'); await until(() => js('!slk.session.quiet()')); }, open: () => press('m') },
  },
};

// A point of the first element of selector that shows, is on top there,
// and lies outside the top layer; null when there is none.
await js(`window.ptOn = (selector, not = '') => {
  const top = slk.top()?.el?.();
  for (const e of document.querySelectorAll(selector)) {
    if (not && e.matches(not)) continue;
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    for (const fy of [0.5, 0.25, 0.75]) for (const fx of [0.5, 0.25, 0.75, 0.9, 0.1]) {
      const x = Math.round(r.left + r.width * fx), y = Math.round(r.top + r.height * fy);
      if (x < 1 || y < 1 || x >= innerWidth - 1 || y >= innerHeight - 1) continue;
      const at = document.elementFromPoint(x, y);
      if (at && e.contains(at) && !top?.contains(at)) return [x, y];
    }
  }
  return null;
}`);
// A point of empty ground: inside root (the window with none), on
// nothing that acts, and outside the top layer.
await js(`window.ptEmpty = (root, not) => {
  const top = slk.top()?.el?.();
  const r = root ? document.querySelector(root)?.getBoundingClientRect() : { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
  if (!r || r.right - r.left < 4) return null;
  for (let y = Math.round(r.bottom) - 6; y > r.top + 2; y -= 12) for (let x = Math.round(r.left) + 6; x < r.right - 2; x += 12) {
    if (x < 1 || y < 1 || x >= innerWidth - 1 || y >= innerHeight - 1) continue;
    const at = document.elementFromPoint(x, y);
    if (!at || top?.contains(at) || at.closest(not) || (root && !at.closest(root)) || slk.acting(at)) continue;
    return [x, y];
  }
  return null;
}`);
const controls = 'button, a, input, textarea, select, label, summary, [role="button"], article.msg, #keyline, #held, .toast';
// The places outside, by name: where the click lands. slack: only while
// the frame shows Slack (the channel and its list); panel: only beside
// the Claude Code panel.
const places = [
  { name: 'a button in a channel message', slack: true, pt: () => js("(document.getElementById('c-7.0').scrollIntoView({ block: 'center' }), ptOn('#c-7\\\\.0 button.press:not([data-confirm-title])'))") },
  { name: "a channel message's text", slack: true, pt: () => js("ptOn('#channel article.msg .body p')") },
  { name: "the channel list's row", slack: true, pt: () => js("ptOn('#list .lrow')") },
  { name: 'empty ground outside the columns', slack: true, pt: () => js(`ptEmpty('', ${JSON.stringify(`${controls}, .col, #pinned, .pn-menu`)})`) },
  { name: 'another row of the sidebar', pt: () => js("ptOn('#pinned .pn-row', '.at, [aria-current=\"true\"]')") },
  { name: "the sidebar's empty space", pt: () => js(`ptEmpty('#pinned', ${JSON.stringify(`${controls}, .pn-stop`)})`) },
  { name: "a thread message's text", pt: () => js("ptOn('#thread article.msg .body p')") },
  { name: 'the reply box', pt: () => js("ptOn('#box')") },
  { name: "the Claude Code panel's text", panel: true, pt: () => js("ptOn('.sp-panel .sp-text')") },
  { name: "the Claude Code panel's box", panel: true, pt: () => js("ptOn('.sp-panel textarea')") },
];

// What the reader has: the layers open, where his keys and his cursor
// are, the selection, the view, and what was sent.
const here = () => js(`(() => { const a = document.activeElement; return { open: slk.layers.filter((l) => l.open()).map((l) => l.name), keys: slk.keyboardAt(), on: !a || a === document.body ? 'the body' : a.tagName.toLowerCase() + (a.id ? '#' + a.id : '') + '.' + String(a.className).split(' ')[0], field: !!a?.matches?.('input, textarea, select'), selected: [...document.querySelectorAll('article.msg.sel')].map((m) => m.id).join(' '), view: document.getElementById('frame').dataset.view, sent: sent.slice(), held: slk.holding() }; })()`);
// opened opens name by way from a page with no layer open, and is what
// the reader had just before the act that opened it.
const opened = async (name, way) => {
  await closeAll();
  if (way.panel) {
    state.session = true;
    s.push('session');
    await page.asReader("slk.pinned.view('thread')");
    await until(() => js('slk.session.reachable()'));
  }
  await page.endHold();
  await way.prep?.();
  const before = await here();
  await way.open();
  if (!(await until(() => isOpen(name), 1500))) throw new Error(`it did not open: ${JSON.stringify(await here())}`);
  return before;
};
const rows = [];
const cell = async (r, run) => {
  try {
    await run();
  } catch (e) {
    r.error = String(e.message || e).slice(0, 500);
  }
  rows.push(r);
  console.log('INFO', JSON.stringify(r));
};
await page.size(1920, 900);
for (const name of menus) {
  if ((only && !only.includes(name)) || !ways[name]) continue;
  for (const [wayName, way] of Object.entries(ways[name])) {
    for (const place of places.filter((p) => (way.panel ? !p.slack : !p.panel))) {
      const r = { menu: name, way: wayName, place: place.name };
      await cell(r, async () => {
        await opened(name, way);
        const ground = await here();
        const pt = await place.pt();
        if (!pt) {
          r.na = 'nothing there to click, or the menu covers it';
          return;
        }
        await js('sent.length = 0');
        await page.mouse(pt[0], pt[1], true);
        await sleep(80);
        const after = await here();
        r.closed = !after.open.includes(name);
        r.did = [
          ...after.sent.map((t) => `sent ${t}`),
          ...after.open.filter((l) => l !== name).map((l) => `opened ${l}`),
          ...(after.selected !== ground.selected ? [`selected ${after.selected || 'nothing'}`] : []),
          ...(after.view !== ground.view ? [`the view went to ${after.view}`] : []),
          ...(after.field && r.closed ? [`the cursor went into ${after.on}`] : []),
          ...(after.held ? ['a hold'] : []),
        ];
      });
    }
    // A second click on what opened it closes it.
    if (way.opener) {
      const r = { menu: name, way: wayName, place: 'what opened it, a second click' };
      await cell(r, async () => {
        await opened(name, way);
        // Past the browser's multi-click time: a second press sooner is
        // a double click's, judged against the first (page.js, aimed).
        await sleep(550);
        const pt = await js(`ptOn(${JSON.stringify(way.opener)})`);
        if (!pt) {
          r.na = 'the menu covers what opened it';
          return;
        }
        await js('sent.length = 0');
        await page.mouse(pt[0], pt[1], true);
        await sleep(80);
        const after = await here();
        r.closed = !after.open.includes(name);
        r.did = [...after.sent.map((t) => `sent ${t}`), ...after.open.filter((l) => l !== name).map((l) => `opened ${l}`)];
      });
    }
    // Esc closes it. His keys are then where they were before the act
    // that opened it, or where that act put them (a click on a button of
    // the list puts them in the list): listed.
    const r = { menu: name, way: wayName, place: 'Esc' };
    await cell(r, async () => {
      const before = await opened(name, way);
      await js('sent.length = 0');
      await page.key('Escape');
      await sleep(80);
      const after = await here();
      r.closed = !after.open.length;
      r.keys = { before: before.keys, after: after.keys };
      r.did = after.sent.map((t) => `sent ${t}`);
    });
  }
}
await closeAll();
await page.size(1440, 900);
fs.writeFileSync(path.join(shots, 'menus-outside.json'), JSON.stringify(rows, null, 1));

const said = (r) => `${r.menu} (by ${r.way}) | ${r.place}${r.did?.length ? ` | ${r.did.join(', ')}` : ''}`;
const outside = rows.filter((r) => !['Esc', 'what opened it, a second click'].includes(r.place) && !r.na && !r.error);
const stayed = outside.filter((r) => !r.closed);
const acted = outside.filter((r) => r.closed && r.did.length);
check(`the walk opens every menu the page has (${menus.length}: ${menus.join(', ')})`, only || (t3 && menus.every((n) => ways[n]) && Object.keys(ways).every((n) => menus.includes(n))), { noWay: menus.filter((n) => !ways[n]), gone: Object.keys(ways).filter((n) => !menus.includes(n)) });
check(`a click outside a menu closes it, wherever it lands and however the menu was opened (${outside.length} clicks, ${new Set(outside.map((r) => r.menu)).size} menus)`, !stayed.length && (only || outside.length >= 140), stayed.map(said));
check('the click that closes a menu does nothing else: nothing sent, nothing selected, no field takes the cursor, no other layer, the same view', !acted.length, acted.map(said));
const second = rows.filter((r) => r.place === 'what opened it, a second click' && !r.na && !r.error);
check(`a second click on what opened a menu closes it, and opens nothing (${second.length} openers)`, second.every((r) => r.closed && !r.did.length) && (only || second.length >= 10), second.filter((r) => !r.closed || r.did.length).map(said));
const esc = rows.filter((r) => r.place === 'Esc' && !r.error);
check(`Esc closes a menu and sends nothing (${esc.length} ways)`, esc.every((r) => r.closed && !r.did.length), esc.filter((r) => !r.closed || r.did.length).map(said));
check('(listed for reading) after Esc, the ways whose keys are not where they were before the act that opened the menu', true, esc.filter((r) => r.keys.after !== r.keys.before).map((r) => `${r.menu} (by ${r.way}): ${r.keys.before} -> ${r.keys.after}`));
check('(listed for reading) the cells with nothing to click', true, rows.filter((r) => r.na).map((r) => `${r.menu} (by ${r.way}) | ${r.place}`));
const errors = rows.filter((r) => r.error);
check(`no cell errors (${rows.length} cells)`, !errors.length, errors.map((r) => `${r.menu} (by ${r.way}) | ${r.place} | ${r.error}`));
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
