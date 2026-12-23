// commit-keeps: a commit takes out of the page only what it changes
// (page.js slk.keyed). The page applies every stream and row list through
// one keyed update: a message or row slk did not change keeps its element,
// so a press on it is the same press after the commit as before (the page
// refuses a press whose element left the page, and Chrome sends it no
// click).
//
// 1. keeps: every element of each message or row in a stream is marked; one
//    commit of slk's is given, its own part's or another's; a
//    MutationObserver records each marked element taken out of the page,
//    put back or not. No element of a message or row the commit did not
//    change leaves the page. The streams: the channel, the thread, the
//    Threads, Activity and Drafts views, the Inbox, and the channel list's
//    rows. The commits: in a stream of messages, a message lands, a
//    reaction on another message, another message edited, another
//    deleted, older history; in a view, a row lands, more rows, another
//    row edited, another removed, the header's count; in the list, a count
//    on another row, a row added; and in every stream the typing line, a
//    list count, a message in the other stream.
// 2. press: his mouse down on a target (in a message: its text, a link, a
//    reaction, a Block Kit button; in a view: a row, a row's button; in
//    the list: a row and the Jump to button the page puts in its top) while each commit lands, released after it: where
//    the target kept its element under the pointer, the press does what it
//    does with no commit; where it did not, it is refused and sends
//    nothing. A refused press says one thing (page.js, refuse): "The page
//    moved. Click again.", or, where slk's commit moved his keys (the row
//    they were on in a layer drawn anew), the hold with its cause.
//    The t3 look's Slack view hides the list's Jump to button (the
//    sidebar has Jump, picker.css): the button is pressed in the slk look.
// The presence menu's rows and the message shortcuts, layers drawn from a
// part of slk's, are kept the same way.
// CK_STREAMS (channel|thread|threads|activity|drafts|inbox|list|presence|shortcuts) and
// CK_PARTS (keeps,press) narrow a run.
// Invented content, the stub of layers/setup.mjs, headless Chrome.
import fs from 'node:fs';
import { check, reset, caughtUp, reload } from './holdwalk/table.mjs';
import { done, deadlineIn, sleep, fixture, lookOf } from './lib.mjs';
import { page, js, s, state, until, showView, THREAD, layers } from './layers/setup.mjs';

deadlineIn(+(process.env.CK_DEADLINE || 3_600_000));
state.refuse = () => false;
const ALL = ['channel', 'thread', 'threads', 'activity', 'drafts', 'inbox', 'list', 'presence', 'shortcuts'];
const STREAMS = process.env.CK_STREAMS ? process.env.CK_STREAMS.split('|') : ALL;
const PARTS = new Set((process.env.CK_PARTS || 'keeps,press').split(','));
const VIEWS = { threads: 'view-threads', activity: 'view-activity', drafts: 'view-drafts', inbox: 'inbox' };
const W = 1440, H = 900;
const live0 = state.live, list0 = state.list;
const QUIET = ['look', 'seen', 'read', 'typing', 'draft', 'older'];
const { look } = await lookOf(page);

// ---------- Content ----------
const bk = (id) => `<button type="button" class="btn press" data-index="0" data-block="b${id}" data-action="ok-${id}" data-drawn="d${id}">Approve</button>`;
const pill = (n) => `<button type="button" class="react" data-emoji="tada" title=":tada:" aria-pressed="false"><span class="emoji">🎉</span>${n}</button>`;
const card = (p, id, lead, n = 2) => `<article class="msg" id="${p}${id}.0"><time class="time" title="Today">12:20<span class="ampm">PM</span></time><div class="main"><div class="who"><span class="name">Lee Park</span></div><div class="body"><p>${lead} <a href="https://docs.example/${id}" target="_blank" rel="noopener noreferrer">the doc ${id}</a> for the rest.</p><div class="bk"><div class="acts-bk">${bk(id)}</div></div><div class="reacts">${pill(n)}</div></div></div></article>`;
const LEAD = { 989: 'Notes from the long review on Tuesday are in', 990: 'The plan for the dock is in', 991: 'The crane schedule is in' };
const mine = (p, { n989 = 2, lead991 = LEAD[991], lead990 = LEAD[990], no991 = false } = {}) => card(p, 989, LEAD[989], n989) + card(p, 990, lead990) + (no991 ? '' : card(p, 991, lead991));
const later = (p) => card(p, 992, 'One more thing on the plan from Ana');
const older = (p) => card(p, 988, 'An older note from last week');
const typing = (where) => `<div class="live"><p data-place="T1 C1/">${where === 'channel' ? 'Ana Ruiz is typing' : ''}</p><p data-place="T1 ${THREAD}">${where === 'thread' ? 'Ana Ruiz is typing' : ''}</p></div>`;
const SHORTCUTS = fs.readFileSync(fixture('apps', 'shortcuts.html'), 'utf8');
const listFx = list0 || fs.readFileSync(fixture('merged', 'nothread', 'list.html'), 'utf8');
const listCounted = listFx.replace('aria-label="2 mentions">2</span>', 'aria-label="3 mentions">3</span>');
if (listCounted === listFx) throw new Error('the list fixture has no count to change');
// The list's rows by id, with their drawing; the row with a count of its
// own, and a person's row that is away.
const listRowsAt = [...listFx.matchAll(/<button type="button" class="lrow[^"]*"[^>]*data-id="([^"]+)"[^>]*>[\s\S]*?<\/button>/g)].map((m) => [m[1], m[0]]);
const listRows = listRowsAt.map(([id]) => id);
const [countedRow, countedHTML] = listRowsAt.find(([, h]) => h.includes('aria-label="2 mentions">2</span>')) || [];
const [awayRow, awayHTML] = listRowsAt.find(([, h]) => h.includes('aria-label="away"')) || [];
if (!countedRow || !awayRow) throw new Error('the list fixture has no row with a count, or none away');
const rowCounted = listFx.replace(countedHTML, countedHTML.replace('aria-label="2 mentions">2</span>', 'aria-label="3 mentions">3</span>'));
const rowActive = listFx.replace(awayHTML, awayHTML.replace('aria-label="away"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3.25"/>', 'aria-label="active"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3.5" class="fill"/>'));
if (rowActive === listFx) throw new Error('the away row did not change');
const has = (q) => `!!document.querySelector(${JSON.stringify(q)})`;
const text = (q, re) => `${re}.test(document.querySelector(${JSON.stringify(q)})?.textContent || '')`;
const TYPED = "[...document.querySelectorAll('.live-line')].some((l) => /is typing/.test(l.textContent))";
const COUNTED = "/3 mentions/.test(document.getElementById('list')?.innerHTML || '')";
const common = (where) => [
  { name: 'the typing line', go: () => { state.parts = { ...state.parts, live: () => typing(where) }; return ['live']; }, landed: TYPED, touches: [] },
  { name: "a list count (the Channels section's)", go: () => { state.list = listCounted; return ['list']; }, landed: COUNTED, touches: [] },
];

// A stream: where its messages or rows are (sel), their key, the commits,
// and the press targets.
function streamOf(name) {
  if (name === 'channel' || name === 'thread') {
    const p = name === 'channel' ? 'c-' : 'm-';
    const other = name === 'channel' ? 'thread' : 'channel';
    const id = (n) => `${p}${n}.0`;
    const set = (extra) => () => { state.extra = { ...state.extra, [name]: extra }; return [name]; };
    const msg = `[id="${id(990)}"]`;
    return {
      sel: `#${name} .msgs > article`, key: 'id',
      changes: [
        { name: 'a message lands at the end', go: set(mine(p) + later(p)), landed: has(`[id="${id(992)}"]`), touches: [] },
        { name: `a reaction on another message (${id(989)})`, go: set(mine(p, { n989: 3 })), landed: text(`[id="${id(989)}"] .react`, '/3/'), touches: [id(989)] },
        { name: `another message edited (${id(991)})`, go: set(mine(p, { lead991: 'The crane schedule is up' })), landed: text(`[id="${id(991)}"]`, '/is up/'), touches: [id(991)] },
        { name: `another message deleted (${id(991)})`, go: set(mine(p, { no991: true })), landed: `!document.getElementById('${id(991)}')`, touches: [id(991)] },
        {
          name: name === 'channel' ? 'older history at the top' : 'older replies under the parent',
          go: () => {
            const now = s.commits.findLast((c) => name in c.parts)?.parts[name];
            if (!now) throw new Error(`no ${name} part in the stub's log`);
            const more = name === 'channel' ? now.replace(/^(<div[^>]*>)/, `$1${older(p)}`) : now.replace('</article>', `</article>${older(p)}`);
            if (more === now) throw new Error('the older messages did not go in');
            state.parts = { ...state.parts, [name]: () => more };
            return [name];
          },
          landed: has(`[id="${id(988)}"]`), touches: [],
        },
        ...common(name),
        { name: `a message lands in the ${other}`, go: () => { state.extra = { ...state.extra, [other]: state.extra[other] + later(other === 'channel' ? 'c-' : 'm-') }; return [other]; }, landed: has(other === 'channel' ? '[id="c-992.0"]' : '[id="m-992.0"]'), touches: [] },
        { name: `control: the pressed message ${id(990)} edited`, go: set(mine(p, { lead990: 'The plan for the dock is up' })), landed: text(msg, '/is up/'), touches: [id(990)], control: true },
      ],
      targets: {
        text: `${msg} .body > p`,
        link: `${msg} .body a[href]`,
        reaction: `${msg} .reacts .react`,
        button: `${msg} button.btn`,
      },
    };
  }
  if (VIEWS[name]) {
    const part = VIEWS[name];
    const base = fs.readFileSync(name === 'inbox' ? fixture('inbox', 'inbox.html') : fixture('views', `view-${name}.html`), 'utf8');
    const keys = [...base.matchAll(/<article class="vrow[^"]*" data-key="([^"]*)"/g)].map((m) => m[1]);
    if (keys.length < 3) throw new Error(`the ${name} fixture has ${keys.length} rows`);
    const rowRe = (k) => new RegExp(`<article class="vrow[^"]*" data-key="${k.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}"[\\s\\S]*?</article>`);
    const rowOf = (k) => base.match(rowRe(k))[0];
    const edited = (row) => (row.includes('</p>') ? row.replace('</p>', ' Edited.</p>') : row.replace('</article>', '<p>Edited.</p></article>'));
    const newRow = (key) => edited(rowOf(keys[0]).replace(/data-key="[^"]*"/, `data-key="${key}"`));
    const serve = (html) => () => { if (html === base) throw new Error('the change changed nothing'); state.parts = { ...state.parts, [part]: () => html }; return [part]; };
    const row = (k) => `.vin [data-key="${k}"]`;
    // The pressed row is the first: the commits change others.
    const pressed = row(keys[0]);
    return {
      sel: '.vin article.vrow', key: 'key',
      changes: [
        { name: 'a row lands at the top', go: serve(base.replace(rowOf(keys[0]), newRow('Zz-top') + rowOf(keys[0]))), landed: has(row('Zz-top')), touches: [] },
        { name: 'more rows at the end', go: serve(base.replace(rowOf(keys.at(-1)), rowOf(keys.at(-1)) + newRow('Zz-end'))), landed: has(row('Zz-end')), touches: [] },
        { name: `another row edited (${keys[1]})`, go: serve(base.replace(rowOf(keys[1]), edited(rowOf(keys[1])))), landed: text(row(keys[1]), '/Edited\\./'), touches: [keys[1]] },
        { name: `another row removed (${keys.at(-1)})`, go: serve(base.replace(rowOf(keys.at(-1)), '')), landed: `!document.querySelector(${JSON.stringify(row(keys.at(-1)))})`, touches: [keys.at(-1)] },
        { name: "the header's count", go: serve(base.replace(/(<span class="count">[^<]*)<\/span>/, '$1, one more</span>')), landed: '/one more/.test(document.body.textContent)', touches: [] },
        ...common('channel'),
        { name: 'a message lands in the channel under the view', go: () => { state.extra = { ...state.extra, channel: state.extra.channel + later('c-') }; return ['channel']; }, landed: has('[id="c-992.0"]'), touches: [] },
        { name: `control: the pressed row ${keys[0]} edited`, go: serve(base.replace(rowOf(keys[0]), edited(rowOf(keys[0])))), landed: text(pressed, '/Edited\\./'), touches: [keys[0]], control: true },
      ],
      targets: {
        row: `${pressed} .body`,
        ...(name === 'activity' || name === 'drafts' ? { "row's button": `${pressed} > .vacts button` } : {}),
      },
    };
  }
  if (name === 'list') {
    // The pressed row: the first conversation that is not the counted one.
    const pressedId = listRows.find((k) => !k.startsWith('@') && k !== countedRow && k !== awayRow && !/aria-current/.test(listRowsAt.find(([id]) => id === k)[1]));
    const withRow = listFx.replace(/(<section class="lsec"[^>]*>\s*<button type="button" class="lhead"[\s\S]*?<\/button>)/, `$1<button type="button" class="lrow" data-id="C77"><span class="lname">new-room</span></button>`);
    if (withRow === listFx) throw new Error('no row went in the list');
    return {
      sel: '#list .lrow', key: 'id',
      changes: [
        { name: "the Channels section's count", go: () => { state.list = listCounted; return ['list']; }, landed: COUNTED, touches: [] },
        { name: `a count on another row (${countedRow})`, go: () => { state.list = rowCounted; return ['list']; }, landed: text(`#list .lrow[data-id="${countedRow}"]`, '/3/'), touches: [countedRow] },
        { name: `another person's presence (${awayRow}, away to active)`, go: () => { state.list = rowActive; return ['list']; }, landed: has(`#list .lrow[data-id="${awayRow}"] [aria-label="active"]`), touches: [awayRow] },
        { name: 'a row added to a section', go: () => { state.list = withRow; return ['list']; }, landed: has('#list .lrow[data-id="C77"]'), touches: [] },
        { name: 'the typing line', go: () => { state.parts = { ...state.parts, live: () => typing('channel') }; return ['live']; }, landed: TYPED, touches: [] },
        { name: 'a message lands in the channel', go: () => { state.extra = { ...state.extra, channel: state.extra.channel + later('c-') }; return ['channel']; }, landed: has('[id="c-992.0"]'), touches: [] },
        { name: 'a message lands in the thread', go: () => { state.extra = { ...state.extra, thread: state.extra.thread + later('m-') }; return ['thread']; }, landed: has('[id="m-992.0"]'), touches: [] },
        { name: `control: the pressed row ${pressedId} counted`, go: () => { state.list = listFx.replace(new RegExp(`(data-id="${pressedId}"[^>]*>)`), '$1<span class="lbadge" aria-label="1 mention">1</span>'); return ['list']; }, landed: has(`#list .lrow[data-id="${pressedId}"] .lbadge`), touches: [pressedId], control: true },
      ],
      // The Jump to button: the page's own, in the list's top, where the
      // look shows it.
      targets: { row: `#list .lrow[data-id="${pressedId}"]`, ...(look === 't3' ? {} : { 'the Jump to button': '#list .jump-to' }) },
    };
  }
  if (name === 'presence') {
    const base = fs.readFileSync(fixture('presence', 'active.html'), 'utf8');
    const rowRe = (label) => new RegExp(`<button type="button" class="me-row"[^>]*data-label="${label.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}"[^>]*>[\\s\\S]*?</button>`);
    const rowOf = (label) => { const m = base.match(rowRe(label)); if (!m) throw new Error(`no presence row ${label}`); return m[0]; };
    const serve = (html) => () => { if (html === base) throw new Error('the change changed nothing'); state.parts = { ...state.parts, presence: () => html }; return ['presence']; };
    const row = (kind, label) => `.me-menu .me-row[data-kind="${kind}"][data-label="${label}"]`;
    const pressed = row('snooze', 'Snooze for 1 hour');
    const added = rowOf(':coffee: On a break').replace(':coffee: On a break', 'Lunch').replace(/<span class="nm">[\s\S]*?<\/span>/, '<span class="nm">Lunch</span>');
    return {
      sel: '.me-menu .me-row', key: "a.dataset.kind + ' ' + a.dataset.label",
      changes: [
        { name: 'a recent status removed (Heads down)', go: serve(base.replace(rowOf('Heads down'), '')), landed: `!document.querySelector(${JSON.stringify(row('recent', 'Heads down'))})`, touches: ['recent Heads down'] },
        { name: 'a recent status added', go: serve(base.replace(rowOf(':coffee: On a break'), added + rowOf(':coffee: On a break'))), landed: has(row('recent', 'Lunch')), touches: [] },
        { name: 'his presence set to away (the current row moves)', go: serve(base.replace(rowOf('Active'), rowOf('Active').replace(' aria-current="true"', '')).replace(rowOf('Away'), rowOf('Away').replace('data-label="Away"', 'data-label="Away" aria-current="true"'))), landed: `!!document.querySelector(${JSON.stringify(row('away', 'Away'))})?.hasAttribute('aria-current')`, touches: ['active Active', 'away Away'] },
        ...common('channel'),
        { name: 'control: the pressed row relabeled', go: serve(base.replace(rowOf('Snooze for 1 hour'), rowOf('Snooze for 1 hour').replaceAll('Snooze for 1 hour', 'Snooze for an hour'))), landed: has(row('snooze', 'Snooze for an hour')), touches: ['snooze Snooze for 1 hour'], control: true },
      ],
      targets: { row: pressed },
    };
  }
  if (name === 'shortcuts') {
    const base = SHORTCUTS;
    const rowRe = (act) => new RegExp(`<button type="button" class="sc-row"[^>]*data-action="${act}"[^>]*>[\\s\\S]*?</button>`);
    const rowOf = (act) => base.match(rowRe(act))[0];
    const serve = (html) => () => { if (html === base) throw new Error('the change changed nothing'); state.parts = { ...state.parts, shortcuts: () => html }; return ['shortcuts']; };
    const row = (app, act) => `.sc-list .sc-row[data-app="${app}"][data-action="${act}"]`;
    const added = rowOf('log').replace('data-action="log"', 'data-action="refund"').replace('Log as an expense', 'Ask for a refund');
    return {
      sel: '.sc-list .sc-row', key: "a.dataset.app + ' ' + a.dataset.action",
      changes: [
        { name: 'a shortcut added at the end', go: serve(base.replace(rowOf('log'), rowOf('log') + added)), landed: has(row('A2', 'refund')), touches: [] },
        { name: 'another shortcut renamed (A1 close)', go: serve(base.replace('Close a report', 'Close a report now')), landed: text(row('A1', 'close'), '/now/'), touches: ['A1 close'] },
        { name: 'another shortcut removed (A2 log)', go: serve(base.replace(rowOf('log'), '')), landed: `!document.querySelector(${JSON.stringify(row('A2', 'log'))})`, touches: ['A2 log'] },
        ...common('thread'),
        { name: 'control: the pressed shortcut renamed', go: serve(base.replace('Report a broken kiosk', 'Report a broken kiosk now')), landed: text(row('A1', 'report'), '/now/'), touches: ['A1 report'], control: true },
      ],
      targets: { row: row('A1', 'report') },
    };
  }
  throw new Error(`stream ${name}`);
}

// ---------- The page's marks ----------
// Every element of each message or row, by its key; the observer counts
// those each removal took out.
const MARK = (sel, key) => `(() => {
  window.__mk = new Map();
  const keys = [];
  for (const a of document.querySelectorAll(${JSON.stringify(sel)})) {
    const k = ${key === 'id' ? 'a.id || a.dataset.id' : key === 'key' ? 'a.dataset.key' : key};
    keys.push(k);
    for (const el of [a, ...a.querySelectorAll('*')]) window.__mk.set(el, k);
  }
  window.__out = {};
  window.__outObs?.disconnect();
  window.__outObs = new MutationObserver((recs) => {
    for (const r of recs) for (const n of r.removedNodes) {
      if (n.nodeType !== 1) continue;
      for (const el of [n, ...n.querySelectorAll('*')]) {
        const k = window.__mk.get(el);
        if (k == null) continue;
        const o = (window.__out[k] ||= { n: 0, what: [] });
        o.n++;
        if (o.what.length < 3) o.what.push(el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className ? '.' + el.className.split(' ')[0] : ''));
      }
    }
  });
  window.__outObs.observe(document, { childList: true, subtree: true });
  return keys;
})()`;
const GONE = '(() => { const g = {}; for (const [el, k] of window.__mk) if (!el.isConnected) g[k] = (g[k] || 0) + 1; return g; })()';

async function fresh(name) {
  await page.size(W, H);
  state.extra = { channel: mine('c-'), thread: mine('m-') };
  state.parts = {};
  state.list = list0;
  state.live = live0;
  await reload();
  state.drop = new Set();
  await reset({ thread: true, w: W });
  s.push('channel', 'thread', 'list', 'live');
  await caughtUp();
  await page.endHold();
  if (VIEWS[name]) await showView(name);
  if (name === 'presence' || name === 'shortcuts') {
    if (name === 'shortcuts') { state.parts = { ...state.parts, shortcuts: () => SHORTCUTS }; s.push('shortcuts'); }
    await layers.find((l) => l.name === name).open();
    if (!(await until(() => js(`document.querySelectorAll(${JSON.stringify(name === 'presence' ? '.me-menu .me-row' : '.sc-list .sc-row')}).length >= 3`), 3000))) throw new Error(`the ${name} rows did not show`);
  }
  await sleep(200);
}
const give = async (c) => {
  const names = c.go();
  s.push(...names, { by: '' });
  if (!(await until(() => js(c.landed), 3000))) throw new Error('the change did not land');
};

// ---------- 1. keeps ----------
const keeps = [];
if (PARTS.has('keeps')) {
  for (const name of STREAMS) {
    const st = streamOf(name);
    for (const c of st.changes) {
      const r = { stream: name, change: c.name };
      try {
        await fresh(name);
        r.keys = await js(MARK(st.sel, st.key));
        if (r.keys.length < 3) throw new Error(`only ${r.keys.length} in the stream`);
        await give(c);
        await sleep(300);
        r.out = await js('window.__out');
        r.gone = await js(GONE);
        r.untouched = [...new Set([...Object.keys(r.out), ...Object.keys(r.gone)])].filter((k) => !c.touches.includes(k));
        r.touchedOut = c.touches.filter((k) => r.out[k] || r.gone[k]);
        r.control = !!c.control;
      } catch (e) {
        r.error = String(e).slice(0, 200);
      }
      console.log('INFO', JSON.stringify(r));
      keeps.push(r);
    }
  }
}

// ---------- 2. press ----------
const mouse = (type, xy) => page.cdp('Input.dispatchMouseEvent', { type, x: xy[0], y: xy[1], button: type === 'mouseMoved' ? 'none' : 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 });
// The point of a target: a message's text on its first words, a
// control or a row at its middle; one in a stream away from its edges,
// where the list's top has nothing over it.
const pointOf = (q) => js(`(() => { const e = document.querySelector(${JSON.stringify(q)}); if (!e) return null; let r = e.getBoundingClientRect(); if (!r.width || r.top < (e.closest('#list') ? 0 : 60) || r.bottom > innerHeight - 60) return null; if (e.matches('p')) { const g = document.createRange(); g.setStart(e.firstChild, 0); g.setEnd(e.firstChild, 6); r = g.getBoundingClientRect(); } else if (e.matches('.body')) { r = { left: r.left, width: Math.min(60, r.width), top: r.top, height: Math.min(14, r.height) }; } return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()`);
const SPY = `(() => {
  window.__toasts = [];
  if (!window.__toastSpy) { window.__toastSpy = 1; const t = slk.toast; slk.toast = (x, k) => (window.__toasts.push(String(x)), t.call(slk, x, k)); }
  return 0;
})()`;
// At the pointerdown, what lies under the point is noted, and watched:
// whether it left the page, and whether it lies under the point at the
// release.
const WATCH = (x, y) => `(() => {
  window.__tgt = document.elementFromPoint(${x}, ${y});
  window.__tgtGone = false;
  window.__tgtObs?.disconnect();
  window.__tgtObs = new MutationObserver((recs) => { const t = window.__tgt; if (t && recs.some((r) => [...r.removedNodes].some((n) => n === t || n.contains?.(t)))) window.__tgtGone = true; });
  window.__tgtObs.observe(document, { childList: true, subtree: true });
  return window.__tgt ? window.__tgt.tagName : '';
})()`;
const snap = () => js(`({ sel: document.querySelector('#col-chan article.msg.sel, #col-main article.msg.sel')?.id || '', row: document.querySelector('.vin .vrow.at')?.dataset.key || '', asking: !!document.querySelector('.vrow.asking'), layer: slk.top()?.name || '', held: slk.holding() })`);
async function pressCell(name, target, q, c) {
  const r = { stream: name, target, change: c ? c.name : 'none (the same press with no commit)' };
  try {
    await fresh(name);
    // A row's button shows only under the pointer: the pointer goes to
    // its row first, and the button's point is taken then.
    const rowBtn = target === "row's button";
    let xy = await pointOf(rowBtn ? q.replace(/ > \.vacts button$/, '') : q);
    if (!xy) throw new Error(`the ${rowBtn ? "button's row" : target} is not on screen`);
    await mouse('mouseMoved', xy);
    await sleep(150);
    if (rowBtn) {
      // The bar sits on the line above its row, near the top for the
      // first row: its point counts when the button is what lies there.
      xy = await js(`(() => { const e = document.querySelector(${JSON.stringify(q)}); if (!e) return null; const r = e.getBoundingClientRect(), x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2); return r.width && e.contains(document.elementFromPoint(x, y)) ? [x, y] : null; })()`);
      if (!xy) throw new Error("the row's button does not show under the pointer");
      await mouse('mouseMoved', xy);
    }
    await sleep(450); // past the still time
    await js(SPY);
    r.before = await snap();
    const n0 = s.posts.length, tabs0 = (await page.tabs()).length;
    r.down = await js(WATCH(xy[0], xy[1]));
    await mouse('mousePressed', xy);
    if (c) await give(c);
    await sleep(120);
    r.under = await js(`(() => { const t = window.__tgt, at = document.elementFromPoint(${xy[0]}, ${xy[1]}); return !!t && t.isConnected && (at === t || t.contains(at)); })()`);
    r.tgtGone = await js('window.__tgtGone');
    await mouse('mouseReleased', xy);
    await sleep(700);
    r.after = await snap();
    r.toasts = await js('window.__toasts');
    r.sent = s.posts.slice(n0).map((p) => p.type).filter((t) => !QUIET.includes(t));
    r.tabs = (await page.tabs()).length - tabs0;
    r.control = !!c?.control;
  } catch (e) {
    r.error = String(e).slice(0, 200);
  }
  await js('(window.__tgtObs?.disconnect(), 0)').catch(() => {});
  for (const t of await page.tabs()) {
    if (t.url === (await js('location.href'))) continue;
    const port = new URL(t.webSocketDebuggerUrl || 'ws://127.0.0.1:0/').port;
    if (port && port !== '0') await fetch(`http://127.0.0.1:${port}/json/close/${t.id}`).catch(() => {});
  }
  await page.cdp('Page.bringToFront', {}).catch(() => {});
  console.log('INFO', JSON.stringify(r));
  await page.endHold();
  return r;
}
const presses = [];
if (PARTS.has('press')) {
  for (const name of STREAMS) {
    const st = streamOf(name);
    for (const [target, q] of Object.entries(st.targets)) {
      const base = await pressCell(name, target, q, null);
      presses.push(base);
      for (const c of st.changes) {
        const r = await pressCell(name, target, q, c);
        r.base = base;
        presses.push(r);
      }
    }
  }
}

// ---------- Checks ----------
const moved = (r) => (r.toasts || []).some((t) => /The page moved\. Click again\./.test(t));
if (PARTS.has('keeps')) {
  const k = keeps.filter((r) => !r.error);
  check(`(listed for reading) per stream and commit, the messages or rows it took out, of all (${k.length} ran)`, true, k.map((r) => [r.stream, r.change, `${Object.keys(r.out).length} of ${r.keys.length} taken out, ${Object.keys(r.gone).length} drawn again`, Object.entries(r.out).slice(0, 4).map(([key, o]) => `${key}: ${o.n} (${o.what.join(' ')})`).join('; ')]));
  const bad = k.filter((r) => r.untouched.length);
  check(`a commit takes out of the page only what it changes: no element of a message or row it did not change leaves the page (${k.length} commits in ${[...new Set(k.map((r) => r.stream))].length} streams; ${bad.length} take one out)`, k.length > 0 && !bad.length, bad.map((r) => [r.stream, r.change, `${r.untouched.length} of ${r.keys.length} untouched taken out`, r.untouched.slice(0, 6).join(' ')]));
  const ctl = k.filter((r) => r.control);
  check(`(control) a commit that changes a message or row draws it anew: the observer sees it go (${ctl.length} streams)`, ctl.length > 0 && ctl.every((r) => r.touchedOut.length), ctl.filter((r) => !r.touchedOut.length).map((r) => [r.stream, r.change]));
}
if (PARTS.has('press')) {
  const p = presses.filter((r) => !r.error && r.base && !r.base.error);
  check(`(listed for reading) a press while a commit lands: each cell (${p.length} ran)`, true, p.map((r) => [r.stream, r.target, r.change, `under ${r.under}`, `gone ${r.tgtGone}`, `sent ${JSON.stringify(r.sent)} (alone ${JSON.stringify(r.base.sent)})`, `sel ${r.after.sel || r.after.row} (alone ${r.base.after.sel || r.base.after.row})`, `tabs ${r.tabs} (alone ${r.base.tabs})`, `toasts ${JSON.stringify(r.toasts)}`]));
  const same = (r) => !moved(r) && JSON.stringify(r.sent) === JSON.stringify(r.base.sent) && r.tabs === r.base.tabs && r.after.sel === r.base.after.sel && r.after.row === r.base.after.row && r.after.asking === r.base.after.asking && r.after.layer === r.base.after.layer;
  const kept = p.filter((r) => r.under && !r.tgtGone);
  check(`a press whose target kept its element under the pointer through the commit does what it does with no commit (${kept.length} cells)`, kept.length > 0 && kept.every(same), kept.filter((r) => !same(r)).map((r) => [r.stream, r.target, r.change, `sent ${JSON.stringify(r.sent)} vs ${JSON.stringify(r.base.sent)}`, `sel ${r.after.sel}/${r.after.row} vs ${r.base.after.sel}/${r.base.after.row}`, `tabs ${r.tabs} vs ${r.base.tabs}`, `toasts ${JSON.stringify(r.toasts)}`]));
  const lost = p.filter((r) => !(r.under && !r.tgtGone));
  // In a layer his keys are on the row he pressed, and the commit that
  // draws it anew moved them: the refusal is the hold, with no toast.
  const refused = (r) => (r.before.layer ? r.after.held && !moved(r) : moved(r)) && !r.sent.length && !r.tabs;
  check(`a press whose target the commit took out or moved from under the pointer is refused, saying one thing, "The page moved. Click again." or in a layer the hold, nothing sent (${lost.length} cells, ${lost.filter((r) => r.control).length} of them the control)`, lost.every(refused) && STREAMS.every((n) => lost.some((r) => r.stream === n && r.control)), lost.filter((r) => !refused(r)).map((r) => [r.stream, r.target, r.change, `sent ${JSON.stringify(r.sent)}`, `toasts ${JSON.stringify(r.toasts)}`]));
  const bases = presses.filter((r) => !r.base && !r.error);
  check('(control) with no commit each press acts: it sends, opens, selects or asks', bases.length > 0 && bases.every((r) => r.sent.length || r.tabs || r.after.sel || r.after.row || r.after.asking || r.after.layer), bases.filter((r) => !(r.sent.length || r.tabs || r.after.sel || r.after.row || r.after.asking || r.after.layer)).map((r) => [r.stream, r.target]));
}
const all = [...keeps, ...presses];
check(`no cell errors (${all.filter((r) => r.error).length} of ${all.length})`, !all.some((r) => r.error), all.filter((r) => r.error).map((r) => [r.stream, r.target || '', r.change, r.error]));
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
