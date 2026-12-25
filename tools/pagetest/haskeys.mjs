// One mark for the part that has the keys (haskeys.js, haskeys.css;
// docs/fork.md, "One mark for the part that has the keys"). For each
// part of the page and for every layer (layers/setup.mjs's layers):
// exactly one element has the class has-keys and it is the one the keys
// are in; one line is on the page, on that part's header, and none while
// a layer has the keys, which has an edge instead; the key line starts
// with the part's name; at most one row has the bar, in the part with
// the keys; and no part changes size or position when the keys move.
// Then the mark's colour in each theme: at least 3:1 against the ground
// of every header, with the theme's brightest text where its blue falls
// short.
//
//   node tools/pagetest/haskeys.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { check, done, sleep, fixture } from './lib.mjs';
import { P, M, THREAD, state, s, page, js, until, isOpen, sel, press, landed, showView, closeAll, layers, enterPinned, parts, t3 } from './layers/setup.mjs';

// seen reads the marks off the page as it is drawn: the elements with
// the class, the lines (a header's inset shadow, the list's own mark),
// the rows with a bar (a narrow mark out of the flow on a selected row),
// the key line's first word, and the mark's colour as the page computes
// it. flat and contrast are the test's own measure of two colours as
// painted, apart from the page's (haskeys.js).
await js(`(() => {
  const dot = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const flat = (colours) => { dot.clearRect(0, 0, 1, 1); for (const c of colours) { dot.fillStyle = c; dot.fillRect(0, 0, 1, 1); } return [...dot.getImageData(0, 0, 1, 1).data]; };
  const light = (c) => [0.2126, 0.7152, 0.0722].reduce((sum, k, i) => sum + k * (c[i] / 255 <= 0.03928 ? c[i] / 255 / 12.92 : ((c[i] / 255 + 0.055) / 1.055) ** 2.4), 0);
  const contrast = (a, b) => Math.round(100 * (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05)) / 100;
  const groundOf = (el) => { const out = []; for (let e = el; e; e = e.parentElement) out.unshift(getComputedStyle(e).backgroundColor); return out; };
  const shown = (e) => !!e.getClientRects().length;
  const name = (e) => (e.id ? '#' + e.id : (e.parentElement?.closest('[id]') ? '#' + e.parentElement.closest('[id]').id + ' ' : '') + e.tagName.toLowerCase() + '.' + [...e.classList].filter((c) => !['has-keys', 'keys-target'].includes(c)).join('.'));
  // painted is a colour as the page computes it.
  const painted = (value) => { const probe = document.createElement('i'); probe.style.color = value; document.documentElement.append(probe); const c = getComputedStyle(probe).color; probe.remove(); return c; };
  const heads = '#pinned .pn-ws, #col-chan > .colbody > .head, #col-main > .colbody > .head, #col-side .pv-head, #session .sp-head';
  window.keysSeen = () => {
    const mark = painted('var(--keys-mark)');
    const lines = [];
    for (const h of document.querySelectorAll(heads)) {
      const m = shown(h) && getComputedStyle(h).boxShadow.match(/^(.*) 0px -(\\d+)px 0px 0px inset$/);
      const part = h.closest('#pinned, .colbody, #col-side, #session');
      if (m) lines.push({ part: name(part), colour: m[1], px: +m[2], under: Math.round(h.getBoundingClientRect().bottom - part.getBoundingClientRect().top), contrast: contrast(flat([...groundOf(h), m[1]]), flat(groundOf(h))) });
    }
    // The picker's preview: its line is on the divider its header ends in.
    const meta = document.querySelector('#col-side .pv-meta');
    const on = meta && shown(meta) && getComputedStyle(meta, '::after');
    if (on && on.content !== 'none' && on.position === 'absolute') {
      const top = meta.closest('#col-side').getBoundingClientRect().top;
      lines.push({ part: '#col-side', colour: on.backgroundColor, px: parseFloat(on.height), under: Math.round(meta.getBoundingClientRect().bottom - parseFloat(on.bottom) - top), divider: Math.round(meta.querySelector('.in').getBoundingClientRect().bottom - top), wide: parseFloat(on.width) === meta.previousElementSibling.getBoundingClientRect().width, contrast: contrast(flat([...groundOf(meta), on.backgroundColor]), flat(groundOf(meta))) });
    }
    const list = document.getElementById('list');
    const own = getComputedStyle(list, '::before');
    if (shown(list) && own.content !== 'none' && own.position === 'sticky') lines.push({ part: '#list', colour: own.backgroundColor, px: parseFloat(own.height), under: parseFloat(own.top) + parseFloat(own.height), contrast: contrast(flat([...groundOf(list), own.backgroundColor]), flat(groundOf(list))) });
    const bars = [];
    for (const row of document.querySelectorAll('.msg.sel, .at, .kb')) {
      if (!shown(row)) continue;
      for (const p of ['::before', '::after']) {
        const c = getComputedStyle(row, p);
        if (c.content === 'none' || c.display === 'none' || c.position !== 'absolute' || !(parseFloat(c.width) <= 4) || !(parseFloat(c.height) > 8) || flat([c.backgroundColor])[3] === 0) continue;
        bars.push({ row: name(row), in: name(row.closest('.has-keys') || document.body), px: parseFloat(c.width), left: parseFloat(c.left), colour: c.backgroundColor, contrast: contrast(flat([...groundOf(row), c.backgroundColor]), flat(groundOf(row))) });
      }
      // A bar painted on the row itself (a layer's row in the main look).
      const own = getComputedStyle(row);
      const paint = own.backgroundImage.match(/^linear-gradient\\((rgba?\\([^)]*\\)|color\\([^)]*\\)), /);
      if (paint && parseFloat(own.backgroundSize) <= 4) bars.push({ row: name(row), in: name(row.closest('.has-keys') || document.body), px: parseFloat(own.backgroundSize), left: 0, colour: paint[1], contrast: contrast(flat([...groundOf(row), paint[1]]), flat(groundOf(row))) });
    }
    const has = [...document.querySelectorAll('.has-keys')];
    // A layer's own rows with its cursor: as wide as the layer, which a
    // key of the emoji grid and a candidate of the command line are not.
    const rows = has[0] && !has[0].matches('#pinned, #list, .colbody, #col-side, #session') ? [...has[0].querySelectorAll('.at')].filter((r) => shown(r) && r.getBoundingClientRect().width > has[0].getBoundingClientRect().width / 2).map((r) => ({ row: name(r), fill: getComputedStyle(r).backgroundColor })) : [];
    const acts = [...document.querySelectorAll('.vrow.at > .vacts')].filter(shown).map((a) => Math.round(a.getBoundingClientRect().top - [...a.closest('.colbody').querySelectorAll(':scope > .head')].find(shown).getBoundingClientRect().bottom));
    const top = slk.top();
    const drawn = top?.el?.();
    const word = document.getElementById('keys-part');
    return {
      has: has.map(name), mark, lines, bars, rows, acts,
      fill: painted('var(--keys-fill)'),
      esc: [...document.querySelectorAll('#keyline kbd')].filter((k) => shown(k) && k.textContent === 'Esc').length,
      layer: drawn && shown(drawn) ? name(drawn) : '',
      edge: has.map((e) => { const c = getComputedStyle(e); const f = e.matches('.cmdline') ? getComputedStyle(e.querySelector('input')) : null; return f ? [f.borderTopStyle, f.borderTopWidth, f.borderTopColor].join(' ') : [c.outlineStyle, c.outlineWidth, c.outlineColor].join(' '); })[0] || '',
      word: word && shown(word) ? word.textContent : '',
      first: document.getElementById('keyline').firstElementChild === word,
      ink: document.documentElement.dataset.keysMark || '',
    };
  };
  // fills is how far each fill stands from the ground under it, as a
  // contrast: the row the keys are on, and the rows selected or open
  // where the keys are not.
  window.keysFills = () => {
    const far = (row, p) => { const c = getComputedStyle(row, p).backgroundColor, b = getComputedStyle(row); return { row: name(row), fill: c, outlined: parseFloat(b.borderTopWidth) > 0 && flat([b.borderTopColor])[3] > 0, contrast: contrast(flat([...groundOf(row.parentElement), c]), flat(groundOf(row.parentElement))) }; };
    return {
      half: painted('var(--keys-quiet)'),
      keys: [...document.querySelectorAll('.has-keys .msg.sel.act, .has-keys .vrow.at, .has-keys .irow.at')].filter(shown).map((r) => far(r, '::before')).concat([...document.querySelectorAll('#list.has-keys .kb, #pinned.has-keys .pn-stop.at')].filter(shown).map((r) => far(r))),
      quiet: [...document.querySelectorAll('.msg.sel')].filter((r) => shown(r) && !r.closest('.has-keys')).map((r) => far(r, '::before')),
      open: [...document.querySelectorAll('#list :is(.frame:not(.covered) .lrow[aria-current], .frame.covered .lrow[data-view="inbox"][data-shown]):not(.kb), #pinned :is(.pn-row, .pn-nav)[aria-current="true"]:not(.at)')].filter(shown).map((r) => far(r)),
      amber: [...document.querySelectorAll('#pinned .pn-row[data-rank="needs"]')].filter(shown).map((r) => ({ row: name(r), at: r.matches('.at'), open: r.matches('[aria-current="true"]'), halted: 'halted' in r.dataset, ground: getComputedStyle(r).backgroundColor === painted('var(--pn-amber-row)'), fill: far(r).fill, outlined: far(r).outlined, word: r.querySelector('.st') ? getComputedStyle(r.querySelector('.st')).color : '', shadow: getComputedStyle(r).boxShadow, edge: getComputedStyle(r).borderLeftWidth })),
      buttons: [...document.querySelectorAll('.msg > .acts')].filter((a) => shown(a) && !a.closest('.has-keys')).map((a) => name(a.parentElement)),
    };
  };
  // rects is where every part, header and the key line is, by name, and,
  // with rows, how big each row is, in the page's order.
  window.keysRects = (rows) => {
    const box = (e, place) => { const r = e.getBoundingClientRect(); return (place ? [r.x, r.y] : []).concat([r.width, r.height]).map((n) => Math.round(n * 100) / 100).join(' '); };
    return Object.fromEntries([...document.querySelectorAll('#pinned, #list, #col-chan, #col-main, #col-side, #session, #keyline, .colbody, ' + heads + ', .sl-head')].filter(shown).map((e) => [name(e), box(e, true)])
      .concat(rows ? [...document.querySelectorAll('.pn-row, .pn-nav, .lrow, article.msg, .vrow')].filter(shown).map((e, i) => ['row ' + i + ' ' + e.tagName.toLowerCase(), box(e, false)]) : []));
  };
})()`);
const seen = () => js('keysSeen()');
const sameAs = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// moved is what is in both measures and not where, or as big as, it was,
// and what is in one only when all must stay.
const moved = (was, now, all) => Object.keys({ ...was, ...now }).filter((k) => (k in was && k in now ? was[k] !== now[k] : all)).map((k) => `${k}: ${was[k]} -> ${now[k]}`);

// base is a reader who has been in the thread and in the conversation:
// a message is selected in each.
const base = async () => {
  await closeAll();
  await page.endHold();
  await sel(`m-${P}`);
  await sel('c-5.0');
  await page.endHold();
};
// The thread view, with a Claude Code session beside the thread.
const threadView = async () => {
  state.session = true;
  s.push('session');
  await page.asReader("slk.pinned.view('thread')");
  await until(() => js('slk.session.reachable()'));
};
// A view with the keys on its first row: the reader's j, once the hold
// slk's move started has ended.
const view = (name) => async () => {
  await showView(name);
  await page.asReader("slk.focusColumn(document.getElementById('channel'))");
  await page.endHold();
  await press('j');
};
// The picker's preview: slk's answer for the thread under the cursor.
if (t3) parts['thread-preview'] = () => state.preview || '';
const preview = async () => {
  await press('n');
  await until(() => js("frameEl.dataset.view === 'pick'"));
  // The picker asks for the thread under its cursor once it has rested.
  await until(() => s.posts.some((p) => p.type === 'preview-thread'));
  const asked = s.posts.findLast((p) => p.type === 'preview-thread');
  state.preview = fs.readFileSync(fixture('picker', 'preview-1.html'), 'utf8').replace(/data-key="[^"]*"/, `data-key="${asked.channel}/${asked.thread}"`);
  s.push('thread-preview');
  await until(() => js('slk.picker.place()'));
  await page.asReader("(slk.columns.go('preview'), slk.keyline())");
};
const leavePicker = async () => {
  if ((await js('frameEl.dataset.view')) !== 'pick') return;
  await page.asReader("(slk.picker.leave(), slk.keyline())");
  await page.key('Escape');
  state.preview = '';
  s.push('thread-preview');
  await until(() => js("frameEl.dataset.view !== 'pick'"));
};

const COLBODY = (col) => `#${col} div.colbody`;
// Each part: how the reader gets the keys there, the element that has
// them, its name in the key line, and whether a row carries the cursor.
const title = () => js("document.querySelector('#chan-head [data-title]').dataset.title");
const ground = [
  { part: 'the sidebar of threads', t3: true, go: async () => { await enterPinned(); await press('j'); }, has: '#pinned', word: 'Sidebar', row: true },
  { part: "Slack's channel list", go: async () => { await page.asReader('slk.list.enter()'); await press('j'); await press('j'); }, has: '#list', word: 'Channels', row: true },
  { part: 'a conversation', go: async () => {}, has: COLBODY('col-chan'), word: title, row: true },
  { part: 'a thread', go: async () => { await sel(`m-${P}`); }, has: COLBODY('col-main'), word: 'Thread', row: true },
  { part: 'the Claude Code panel', t3: true, go: async () => { await threadView(); await sel(`m-${P}`); await page.asReader('slk.session.enter()'); }, has: '#session', word: 'Claude Code', row: false },
  { part: 'the Threads view', go: view('threads'), has: COLBODY('col-chan'), word: 'Threads', row: true },
  { part: 'the Drafts view', go: view('drafts'), has: COLBODY('col-chan'), word: 'Drafts', row: true },
  { part: 'the Activity view', go: view('activity'), has: COLBODY('col-chan'), word: 'Activity', row: true },
  { part: 'the Inbox', go: view('inbox'), has: COLBODY('col-chan'), word: 'Inbox', row: true },
  { part: "the picker's preview", t3: true, go: preview, has: '#col-side', word: 'Preview', row: false },
  { part: "the thread's box", go: async () => { await sel(`m-${P}`); await press('i'); }, has: COLBODY('col-main'), word: 'Thread', row: false, box: '#box-shell' },
  { part: "the conversation's box", go: async () => { await press('i'); }, has: COLBODY('col-chan'), word: title, row: false, box: '#col-chan .box' },
  { part: "the Claude Code panel's box", t3: true, go: async () => { await threadView(); await sel(`m-${P}`); await page.asReader('slk.session.enter()'); await press('i'); }, has: '#session', word: 'Claude Code', row: false, box: '#session .sp-boxrow' },
].filter((g) => !g.t3 || t3);

await page.size(1440, 900);

// ---------- each part of the ground ----------

for (const g of ground) {
  await base();
  await g.go();
  await landed();
  await page.endHold();
  await page.mouse(2, 2, false); // the pointer rests on no row
  await sleep(60);
  const w = await seen();
  const word = typeof g.word === 'function' ? await g.word() : g.word;
  check(`with the keys in ${g.part}, exactly one element has has-keys: ${g.has}`, sameAs(w.has, [g.has]), w.has);
  // The line: one on the page, on that part's header (the list's own
  // mark where its header is), two px in the mark's colour.
  // The preview's header has two rows and ends in a divider: the line is
  // on the divider, as wide as the part.
  const under = g.has === '#col-side' ? w.lines[0]?.divider : !t3 && g.has === '#list' ? 2 : t3 ? 52 : w.lines[0]?.under;
  if (g.has === '#col-side') check(`with the keys in ${g.part}, the line is on the divider its header ends in, as wide as the header`, w.lines[0]?.under === w.lines[0]?.divider && w.lines[0]?.divider > 52 && w.lines[0]?.wide, w.lines);
  check(`with the keys in ${g.part}, one line is on the page, on its header's bottom edge, 2 px in the mark's colour`, w.lines.length === 1 && w.lines[0].part === g.has && w.lines[0].px === 2 && w.lines[0].colour === w.mark && w.lines[0].under === under, { lines: w.lines, mark: w.mark, under });
  check(`with the keys in ${g.part}, the key line starts with "${word}"`, w.word === word && w.first, { word: w.word, first: w.first });
  check(`with the keys in ${g.part}, ${g.row ? 'exactly one row has the bar, in that part, 3 px in the mark\'s colour' : 'no row has a bar'}`, g.row ? w.bars.length === 1 && w.bars[0].in === g.has && w.bars[0].px === 3 && w.bars[0].colour === w.mark : !w.bars.length, w.bars);
  // A row that is open where the cursor is not (the open conversation's,
  // the open thread's, the picker's "New thread") has half of the
  // cursor's fill and no outline.
  const f = await js('keysFills()');
  check(`with the keys in ${g.part}, every row that is open and not the cursor's has half of the cursor's fill and no outline`, f.open.every((o) => o.fill === f.half && !o.outlined), { half: f.half, open: f.open });
  check(`with the keys in ${g.part}, the buttons of the row with the keys stand 4 px or more under the header's line`, w.acts.every((gap) => gap >= 4), w.acts);
  check(`with the keys in ${g.part}, the key line names Esc once at most`, w.esc <= 1, w.esc);
  if (g.box) {
    const edge = await js(`getComputedStyle(document.querySelector(${JSON.stringify(g.box)})).borderTopColor`);
    check(`with the cursor in ${g.part}, the box's edge is the mark's colour`, edge === w.mark, { edge, mark: w.mark });
  }
  // The shot, which PAGE_TEST_CONTRAST measures in the theme of the run.
  await page.shot(`haskeys-${g.part.replace(/[^a-z]+/gi, '-').toLowerCase()}.png`);
  await leavePicker?.();
}

// ---------- every layer ----------

const words = { more: 'Menu', commands: 'Menu', jump: 'Jump', forward: 'Forward', 'all-keys': 'All keys', react: 'Emoji picker', delete: 'Question', 'list-filter': 'List filter', 'session-option': 'Menu', 'pinned-row': 'Menu', 'marks-wait': 'Thread' };
for (const L of layers) {
  await base();
  await L.open();
  await until(() => isOpen(L.name));
  await page.mouse(2, 2, false);
  await sleep(60);
  const w = await seen();
  if (w.layer) {
    check(`over ${L.name}, exactly one element has has-keys, the layer's own, with a 1 px edge in the mark's colour, and no part has a line`, sameAs(w.has, [w.layer]) && w.edge === `solid 1px ${w.mark}` && !w.lines.length, { has: w.has, layer: w.layer, edge: w.edge, mark: w.mark, lines: w.lines });
  } else {
    // A layer that draws nothing (the wait for a mark letter): the keys'
    // part keeps the class and its line.
    check(`over ${L.name}, which draws nothing, the part under it keeps has-keys and its line`, w.has.length === 1 && w.lines.length === 1 && w.lines[0].part === w.has[0], { has: w.has, lines: w.lines });
  }
  // The command line is the key line's own start: no name stands before it.
  if (L.name === 'command-line') check('over command-line, the key line starts with the command line itself', !w.word && (await js("document.getElementById('keyline').firstElementChild.matches('.cmdline.has-keys')")), { word: w.word });
  else check(`over ${L.name}, the key line starts with a name${words[L.name] ? `: "${words[L.name]}"` : ''}`, w.first && !!w.word && (!words[L.name] || w.word === words[L.name]), { word: w.word, first: w.first });
  if (!w.layer) check(`over ${L.name}, at most one row has a bar, in the part that keeps the keys`, w.bars.length <= 1 && w.bars.every((b) => b.in === w.has[0] && b.colour === w.mark), w.bars);
  else check(`over ${L.name}, ${w.rows.length ? "the layer's own row with the keys has the cursor's fill and the one bar, 3 px in the mark's colour" : 'no row has a bar'}`, w.rows.length <= 1 && w.bars.length === w.rows.length && w.bars.every((b) => b.in === w.has[0] && b.px === 3 && b.colour === w.mark) && w.rows.every((r) => r.fill === w.fill), { rows: w.rows, bars: w.bars, fill: w.fill });
  check(`over ${L.name}, the key line names Esc once at most`, w.esc <= 1, w.esc);
  if (['more', 'commands', 'jump', 'delete', 'pinned-row', 'session-option'].includes(L.name)) await page.shot(`haskeys-over-${L.name}.png`);
  // The keys go back under it on Esc: every part and header that shows
  // both with it open and after is where it was and as big.
  const open = await js('keysRects()');
  await page.key('Escape');
  const closed = await until(async () => !(await isOpen(L.name)), 1000);
  const after = await js('keysRects()');
  check(`${L.name} closes on Esc and the keys go back: every part and header is where it was and as big`, closed && !moved(open, after, false).length, { closed, moved: moved(open, after, false).slice(0, 8) });
}
await closeAll();

// ---------- one cursor: the rows where the keys are not ----------

// With the keys in the channel list, on a row that is not the open
// conversation's: its fill is the strongest in the list, the open row
// keeps a quieter one, and the messages selected in the conversation and
// the thread keep a quieter fill than a message with the keys has, with
// no bar and no buttons.
for (const theme of ['dark', 'light']) {
  await page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
  await base();
  const own = (await js('keysFills()')).keys[0] || { contrast: 0 };
  await page.asReader('slk.list.enter()');
  await press('j');
  await press('j');
  await page.mouse(2, 2, false);
  await sleep(60);
  const f = await js('keysFills()');
  check(`${theme}: with the keys in the channel list, its row has the cursor's fill, and the open conversation's row half of it, which still shows on the list`, f.keys.length === 1 && f.keys[0].fill === (await seen()).fill && f.open.length >= 1 && f.open.every((o) => o.fill === f.half && o.contrast > 1 && o.contrast < f.keys[0].contrast), f);
  check(`${theme}: with the keys in the channel list, the messages selected elsewhere keep a fill, quieter than a message with the keys has, and no buttons`, f.quiet.length === 2 && f.quiet.every((q) => q.fill === f.half && q.contrast > 1 && q.contrast < own.contrast) && !f.buttons.length, { own, quiet: f.quiet, buttons: f.buttons });
  if (t3) {
    // The sidebar: the keys on a row that waits for the reader, whose
    // amber ground the fill cannot show on: the bar does, at 3:1.
    await base();
    await enterPinned();
    await page.asReader(`(slk.pinnedList.enter(document.querySelector('#pinned .pn-row[data-rank="needs"]:not([aria-current="true"])').dataset.key), slk.keyline())`);
    await page.mouse(2, 2, false);
    await sleep(60);
    const w = await seen();
    const p = await js('keysFills()');
    check(`${theme}: on a sidebar row that needs the reader, the bar shows at 3:1 against the row's amber ground`, w.bars.length === 1 && /data-rank|pn-row/.test(w.bars[0].row) && w.bars[0].colour === w.mark && w.bars[0].contrast >= 3, w.bars);
    console.log(`INFO ${theme}: the bar against the amber ground of a row that needs the reader: ${w.bars[0]?.contrast}`);
    check(`${theme}: on a sidebar row that needs the reader, the row keeps its amber ground under the bar`, p.amber.some((a) => a.at) && p.amber.filter((a) => a.at).every((a) => a.ground), p.amber);
    check(`${theme}: with the keys in the sidebar, the open thread's row and the "Slack" row keep half of the cursor's fill, with no outline`, p.open.length >= 1 && p.open.every((o) => o.fill === p.half && !o.outlined && o.contrast >= 1), p.open);
    // A halted card: 1 px of amber on each side and no thick left edge,
    // and with the keys on it the bar stands inside the outline.
    const halted = p.amber.filter((a) => a.halted);
    check(`${theme}: a halted card has a 1 px edge on its left as on its other sides, and no thick one`, halted.length >= 1 && halted.every((a) => a.edge === '1px' && a.shadow === 'none'), halted);
    await page.asReader(`(slk.pinnedList.enter(document.querySelector('#pinned .pn-row[data-halted]').dataset.key), slk.keyline())`);
    await sleep(60);
    const h = await seen();
    check(`${theme}: with the keys on a halted card, the bar stands inside the card's amber outline`, h.bars.length === 1 && h.bars[0].left >= 1 && h.bars[0].px === 3 && h.bars[0].colour === h.mark, h.bars);
    // The open thread's card that needs the reader: drawn as any open row
    // while the keys are elsewhere, its word still amber, as the word of
    // a card that needs him and is not open; with the keys on it, it has
    // its amber ground and the bar.
    const openNeeds = p.amber.find((a) => a.open && !a.at);
    const otherWord = p.amber.find((a) => !a.open && !a.halted && a.word)?.word;
    await page.asReader(`(slk.pinnedList.enter(document.querySelector('#pinned .pn-row[data-rank="needs"][aria-current="true"]').dataset.key), slk.keyline())`);
    await sleep(60);
    const on = await seen();
    const onIt = (await js('keysFills()')).amber.find((a) => a.open && a.at);
    check(`${theme}: the open thread's card that needs the reader is drawn as any open row while the keys are elsewhere (half of the cursor's fill, no outline, its word amber as on a card that is not open), and has its amber ground and the bar with the keys on it`,
      !!openNeeds && openNeeds.fill === p.half && !openNeeds.outlined && !!otherWord && openNeeds.word === otherWord && !!onIt?.ground && on.bars.length === 1 && on.bars[0].colour === on.mark, { openNeeds, otherWord, onIt, bars: on.bars });
  }
}
await page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });

// ---------- nothing moves when the keys move ----------

// The Slack view at 1440 shows the sidebar, the list, the conversation
// and the thread at once: the keys go through each, into a box and a
// menu, and every part, header and row is where it was and as big.
await base();
await sel(`m-${P}`);
const still = await js('keysRects(true)');
const walk = [
  ...(t3 ? [['the sidebar', async () => { await enterPinned(); await press('j'); }]] : []),
  ['the channel list', async () => { await page.asReader('slk.list.enter()'); await press('j'); }],
  ['the conversation', async () => { await page.asReader("slk.columns.go(document.getElementById('channel'))"); }],
  ['the thread', async () => { await page.asReader("slk.columns.go(document.getElementById('thread'))"); }],
];
for (const [where, go] of walk) {
  await go();
  await page.endHold();
  await page.mouse(2, 2, false);
  await sleep(60);
  const off = moved(still, await js('keysRects(true)'), true);
  check(`the keys move to ${where}: every part, header and row is where it was and as big`, !off.length, off.slice(0, 8));
}
if (t3) {
  // The thread view: the sidebar, the thread and the Claude Code panel.
  await base();
  await threadView();
  await sel(`m-${P}`);
  const was = await js('keysRects(true)');
  for (const [where, go] of [['the sidebar', () => page.asReader('(slk.pinnedList.enter(), slk.keyline())')], ['the thread', () => page.asReader("slk.columns.go(document.getElementById('thread'))")], ['the Claude Code panel', () => page.asReader('slk.session.enter()')]]) {
    await go();
    await page.endHold();
    await page.mouse(2, 2, false);
    await sleep(60);
    const off = moved(was, await js('keysRects(true)'), true);
    check(`in the thread view, the keys move to ${where}: every part, header and row is where it was and as big`, !off.length, off.slice(0, 8));
  }
  // Under 1280 px the panel sits under the thread: its line stays under
  // its own header.
  await page.size(760, 600);
  await page.asReader('slk.session.enter()');
  await sleep(150);
  const w = await seen();
  check('at 760 px, with the keys in the Claude Code panel, the one line is under the panel\'s own header', sameAs(w.has, ['#session']) && w.lines.length === 1 && w.lines[0].part === '#session' && w.lines[0].px === 2, w.lines);
  await page.size(1440, 900);
}
await closeAll();

// ---------- the name under 900 px ----------

// Under 900 px the key line holds five hints or so, and the name would
// take the place of one of them: it is out of the line, whole, and the
// part keeps its line. channel.mjs holds the hints the line shows there.
for (const [width, named] of [[760, false], [899, false], [900, true]]) {
  await page.size(width, 600);
  await base();
  await sel(`m-${P}`);
  await landed();
  await page.endHold();
  await sleep(150);
  const w = await seen();
  const part = await js("(() => { const p = document.getElementById('keys-part'); return { display: getComputedStyle(p).display, wide: p.getBoundingClientRect().width, text: p.textContent }; })()");
  check(named ? `at ${width} px the key line starts with the name of the part with the keys` : `at ${width} px the key line has no name before its hints: the name is out of the line, whole, and the part with the keys keeps its line`,
    w.lines.length === 1 && (named ? w.word === 'Thread' && w.first && part.wide > 0 : !w.word && part.display === 'none' && part.wide === 0 && part.text === 'Thread'), { word: w.word, part, lines: w.lines.length });
}
await page.size(1440, 900);
await closeAll();

// ---------- the mark's colour in each theme ----------

// The built-in themes, then the fixture's two theme files with their
// colours on the root as themes.js puts a file's, then a theme whose
// blue is the ground's own: in each the line stands at 3:1 or more
// against its header's ground, in the theme's blue unless that falls
// short.
const files = JSON.parse(fs.readFileSync(fixture('themes', 'answer.json'), 'utf8')).themes;
const themes = [
  { name: 'the built-in dark theme', appearance: 'dark', vars: {}, ink: '' },
  { name: 'the built-in light theme', appearance: 'light', vars: {}, ink: '' },
  ...files.map((f) => ({ name: `the theme file ${f.name}`, appearance: f.appearance, vars: f.vars, ink: '' })),
  { name: 'a dark theme whose blue is nearly its ground', appearance: 'dark', vars: { '--blue': '#1c2733' }, ink: 'ink' },
  // The slk look has one palette, a dark one.
  ...(t3 ? [{ name: 'a light theme whose blue is nearly its ground', appearance: 'light', vars: { '--blue': '#cfe0ff' }, ink: 'ink' }] : []),
];
const spots = [
  ...(t3 ? [['the sidebar', async () => { await enterPinned(); }]] : []),
  ['the channel list', async () => { await page.asReader('slk.list.enter()'); }],
  ['the conversation', async () => {}],
  ['the thread', async () => { await sel(`m-${P}`); }],
];
for (const th of themes) {
  await page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: th.appearance }] });
  const low = [];
  const at = []; // the line's contrast in each part, for the log
  let ink = null;
  for (const [where, go] of spots) {
    await base();
    await go();
    await page.endHold();
    // themes.js takes a file's colours off whenever it applies the theme
    // again, so they go on last.
    await js(`(Object.entries(${JSON.stringify(th.vars)}).forEach(([k, v]) => document.documentElement.style.setProperty(k, v)), 0)`);
    await sleep(60);
    const w = await seen();
    ink ??= w.ink;
    at.push(`${where} ${w.lines[0]?.contrast}`);
    if (w.lines.length !== 1 || !(w.lines[0].contrast >= 3) || w.ink !== ink) low.push({ where, lines: w.lines, ink: w.ink });
    await js(`(${JSON.stringify(Object.keys(th.vars))}.forEach((k) => document.documentElement.style.removeProperty(k)), 0)`);
  }
  check(`in ${th.name}, the line stands at 3:1 or more against every header's ground, ${th.ink ? "in the theme's brightest text" : "in the theme's blue"}`, !low.length && ink === th.ink, { low, ink });
  console.log(`INFO in ${th.name}, the line against its header's ground: ${at.join(', ')}`);
}
await page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
await sleep(60);
check('back in a theme whose blue is strong enough, the mark is the blue again', (await seen()).ink === '', await seen());

done();
