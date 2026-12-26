// selected-whole: the message he selects with the keys is shown whole.
//
// Each cell selects a message with the keys (G from 800 px above the
// end; j, step by step, down to the last message; j down to the one
// before the last; k, step by step, up past the column's top edge) and
// reads where the selected message stands: the last line of its text, its own box (reactions, a
// file, a replies line and the "edited" mark are in it), the selection's
// fill, which reaches past the box, and its bar of buttons. All of it is
// above whatever lies over the column's foot: the stream's bottom edge,
// the box, the fade above the box, the typing line, the new-messages
// button, a toast; and under the stream's top edge. A cell says how far
// each part reaches under the first of those, and which one it is.
//
// The cells: the thread's column and the conversation's; a last message
// of one line, of several, with a reaction, with a file, edited, with a
// replies line; at 1440, 1100 and 760 px and in a short window; with no
// theme chosen and with one that draws a picture on the box; the box
// empty and holding four lines; the Claude Code panel beside the thread
// and gone; the typing line showing; both looks. A last message taller
// than the column shows its start on j, to be read from there, and G
// puts the column at its end whatever the message's height.
//
// A landing's gate runs the cells of GATE; the full pass on main
// (PAGE_TEST_FULL=1) runs every cell. SELECTED_ONLY=<regex> runs those of
// every cell whose name matches. Run on lib.mjs's stub and headless
// Chrome; every name is invented.
//
//   node tools/pagetest/selected-whole.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, esc, fixture, deadlineIn } from './lib.mjs';

deadlineIn(600_000);

const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const fx = (n) => read('session', 'following', `${n}.html`);
const KEY = 'C12/1796835120.000100';
const LAST = { stream: 'm-1796838720.000100', 'chan-stream': 'c-1764943320.000100' };

const LINE = 'Kiosk 4 prints one footer now.';
const WORDS = 'Found it: the driver sends the footer twice when the paper sensor flickers. A fix that waits for the sensor to settle is two lines, as asked. I will test it on kiosk 2 and kiosk 4 before lunch and post what I see. '.split(' ');
const words = (n) => Array.from({ length: n }, (_, i) => WORDS[i % WORDS.length]).join(' ');
// The last message's body, by its kind, as slk draws each.
const KINDS = {
  'one line': `<p>${LINE}</p>`,
  'several lines': `<p>${words(120)}</p>`,
  'a reaction': `<p>${LINE}</p><div class="reacts"><button type="button" class="react" data-emoji="eyes" title=":eyes:" aria-pressed="false"><span class="emoji">👀</span>2</button></div>`,
  'a file': `<p>${LINE}</p><div class="file"><svg width="22" height="28" viewBox="0 0 22 28" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M2 1.75h11l7 7v17.5H2z"/><path d="M13 1.75v7h7"/></svg><span><span class="fname"><a class="dl" href="file/file-F9" download="dockside-outage.csv" title="Download">dockside-outage.csv</a></span><span class="fmeta">18 KB</span></span></div>`,
  edited: `<p>${LINE}<span class="edited">(edited)</span></p>`,
  'a replies line': `<p>${LINE}</p><button type="button" class="replies"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3v4.5a2 2 0 0 0 2 2h7M9.5 6.5l3 3-3 3"/></svg><span>2 replies</span><span class="last">last reply 10:12 AM</span></button>`,
  'taller than the column': `<p>${words(900)}</p>`,
};
const msg = (id, time, name, body, attrs = '') => `<article class="msg" id="${id}"${attrs}><time class="time" title="Today">${time}</time><div class="main"><div class="who"><span class="name">${name}</span></div><div class="body">${body}</div></div></article>`;

let st = { kind: 'one line', session: true, live: '' };
const threadHTML = () => {
  const h = quiet('thread');
  const at = h.indexOf('<article class="msg" id="m-1796838480.000100"');
  const lastAt = h.indexOf(`<article class="msg" id="${LAST.stream}"`);
  const fillers = Array.from({ length: 30 }, (_, i) => msg(`m-${1796836000 + i * 60}.000100`, `9:${String(10 + i).padStart(2, '0')}<span class="ampm">AM</span>`, i % 2 ? 'Rowan Ashby' : 'Owen Pike', `<p>Note ${i} on the receipt layout: the footer prints the dock number and the bike's tag twice when the paper runs low.</p>`)).join('');
  return h.slice(0, at) + fillers + h.slice(at, lastAt) + msg(LAST.stream, '9:52<span class="ampm">AM</span>', 'Mei-Lin Castell', KINDS[st.kind], ' data-timeline-row-kind="message"') + '</div>';
};
const channelHTML = () => {
  const h = read('merged', 'thread', 'channel.html');
  const at = h.indexOf('<div class="newline" id="c-new">');
  const fillers = Array.from({ length: 30 }, (_, i) => msg(`c-${1764936000 + i * 60}.000100`, `12:${String(10 + i).padStart(2, '0')}<span class="ampm">PM</span>`, i % 2 ? 'Ines Okafor' : 'Owen Pike', `<p>Label pass ${i}: the pier names overlap the ferry line at the two smallest sizes.</p>`)).join('');
  return h.slice(0, at) + fillers + msg(LAST['chan-stream'], '2:02<span class="ampm">PM</span>', 'Mei-Lin Castell', KINDS[st.kind]) + '</div>';
};
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel-box'].map((n) => [n, () => read('merged', 'thread', `${n}.html`)])),
  channel: channelHTML,
  live: () => `<div class="live"><p data-place="T1 ${KEY}">${esc(st.live)}</p></div>`,
  head: () => quiet('head'),
  thread: threadHTML,
  box: () => quiet('box'),
  pinned: () => fx('pinned'),
  'thread-state': () => fx('thread-state'),
  session: () => (st.session ? fx('session') : ''),
};
// A theme with a picture on the reply box's top edge, in T3 Code's
// shape: an amber block in the box's right corner, as tall as a theme's
// picture may stand (64 px), for which the box keeps room.
const THEMES = {
  names: ['--ground'],
  skipped: [],
  themes: [{
    id: 'harbor-night', name: 'Harbor night', appearance: 'dark', vars: { '--ground': '#10141c' },
    css: "[data-chat-composer-form]{position:relative}\n[data-chat-composer-form]::after{content:'';position:absolute;bottom:100%;right:24px;width:96px;height:64px;pointer-events:none;background:#f59e0b}",
  }],
};
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  answersMovers: true,
  action(b, res) {
    res.statusCode = 202;
    res.end();
  },
  other(n, req, res) {
    if (req.method !== 'GET' || n !== 'themes') return false;
    res.setHeader('Content-Type', 'application/json');
    // slk's answer as the stub gives it (the built-in themes, lib.mjs),
    // with this check's theme file in it.
    res.end(JSON.stringify({ ...s.themes, ...THEMES }));
    return true;
  },
});

const page = await browser({ width: 1440, height: 900 });
const { js } = page;
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
// still waits until the stream's scroll and size are the same over two
// frames, at most 1.5 s.
const still = (id = 'stream') => js(`new Promise((ok) => {
  const s = document.getElementById('${id}');
  const at = () => s.scrollTop + ' ' + s.scrollHeight + ' ' + s.clientHeight;
  const end = performance.now() + 1500;
  let last = at();
  let same = 0;
  const step = () => {
    const now = at();
    same = now === last ? same + 1 : 0;
    last = now;
    if (same >= 2 || performance.now() > end) ok(0);
    else requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
})`);
const wheel = async (dy, id) => {
  const [x, y] = await js(`(() => { const r = document.getElementById('${id}').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 3)]; })()`);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', pointerType: 'mouse' });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: dy, pointerType: 'mouse' });
  await sleep(80);
  await still(id);
};
// The pointer rests in the key line, on no message: the bar is the
// selected message's.
const park = async () => {
  const [x, y] = await js(`(() => { const h = document.getElementById('hints').getBoundingClientRect(); const r = document.getElementById('keyline-right').getBoundingClientRect(); return [Math.round((h.right + r.left) / 2), Math.round(h.top + h.height / 2)]; })()`);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', pointerType: 'mouse' });
};
const keysIn = (id) => page.asReader(`(slk.session.leave(), slk.pinnedList.leave(), slk.list.leave(), document.activeElement?.blur?.(), slk.focusColumn(${id === 'stream' ? 'thread' : 'channel'}), true)`);

// where reads the selected message of a column against what lies over
// the column's foot. under is how far each part of the message reaches
// below the first thing over the foot (over 0: that much is hidden), by
// is that thing, and above how far the message's top is over the
// stream's top edge.
const where = (id) => js(`(() => {
  const s = document.getElementById('${id}');
  const col = s.querySelector('.stream-in');
  const el = document.getElementById(slk.pickedIn(col));
  if (!el) return null;
  const round = (v) => Math.round(v * 10) / 10;
  const sr = s.getBoundingClientRect();
  const dock = s.parentElement.querySelector(':scope > .dock');
  const dr = dock.getBoundingClientRect();
  const fade = getComputedStyle(dock, '::before');
  const live = dock.querySelector(':scope > .live-line:not([hidden])');
  const pill = dock.querySelector('.to-end:not([hidden]) > button');
  const r = el.getBoundingClientRect();
  const over = [["the stream's edge", sr.bottom], ['the box', dr.top]];
  if (fade.content !== 'none') over.push(['the fade above the box', dr.top - parseFloat(fade.height)]);
  if (live?.getClientRects().length) over.push(['the typing line', live.getBoundingClientRect().top]);
  if (pill?.getClientRects().length && pill.getBoundingClientRect().right > r.left && pill.getBoundingClientRect().left < r.right) over.push(['the new-messages button', pill.getBoundingClientRect().top]);
  for (const t of document.querySelectorAll('#toasts .toast-card')) {
    const b = t.getBoundingClientRect();
    if (b.width && b.right > r.left && b.left < r.right && b.top < sr.bottom) over.push(['a toast', b.top]);
  }
  over.sort((a, b) => a[1] - b[1]);
  const [by, foot] = over[0];
  const lines = [];
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (!n.data.trim() || n.parentElement.closest('.acts')) continue;
    range.selectNodeContents(n);
    lines.push(...range.getClientRects());
  }
  const fill = getComputedStyle(el, '::before');
  const bar = el.querySelector(':scope > .acts');
  const barBox = bar && getComputedStyle(bar).display !== 'none' ? bar.getBoundingClientRect() : null;
  const msgs = [...col.querySelectorAll('article.msg')];
  return {
    id: el.id, last: el === msgs.at(-1), fromLast: msgs.length - 1 - msgs.indexOf(el),
    gap: round(s.scrollHeight - s.scrollTop - s.clientHeight), height: round(r.height), room: round(foot - sr.top), by, foot: round(foot), edge: round(sr.bottom),
    bar: el.dataset.bar || '', act: el.classList.contains('act'),
    under: {
      text: round(Math.max(...lines.map((l) => l.bottom)) - foot),
      box: round(r.bottom - foot),
      fill: round(r.bottom - parseFloat(fill.bottom) - foot),
      bar: barBox ? round(barBox.bottom - foot) : null,
    },
    above: round(Math.min(r.top + parseFloat(fill.top), barBox ? barBox.top : Infinity) - sr.top),
    decor: getComputedStyle(document.documentElement).getPropertyValue('--decor-room').trim(),
  };
})()`);
// whole: every part of the selected message is over the foot and under
// the stream's top edge. short says what is hidden, for a row's name.
const hidden = (w) => Object.entries(w.under).filter(([, v]) => v !== null && v > 0.5);
const whole = (w) => !!w && !hidden(w).length && w.above >= -0.5;
const short = (w) => (w ? (whole(w) ? 'whole' : `${hidden(w).map(([k, v]) => `its ${k} ${v} px`).join(', ')} under ${w.by}${w.above < -0.5 ? `, its top ${-w.above} px over the stream's top` : ''}`) : 'no message selected');

// How the keys get to a message at the foot. Each starts from the
// column's end, as the page opens it.
const reaches = {
  'G from 800 px above the end': async (id) => {
    await wheel(-800, id);
    await page.key('G');
  },
  'j, step by step, down to the last message': async (id) => {
    await page.key('G');
    await still(id);
    for (let i = 0; i < 14; i++) await page.key('k');
    await still(id);
    for (let i = 0; i < 14; i++) await page.key('j');
  },
  'j down to the message before the last': async (id) => {
    await page.key('G');
    await still(id);
    for (let i = 0; i < 14; i++) await page.key('k');
    await still(id);
    for (let i = 0; i < 13; i++) await page.key('j');
  },
  'k, step by step, up to a message past the top edge': async (id) => {
    await page.key('G');
    await still(id);
    for (let i = 0; i < 14; i++) await page.key('k');
  },
};
// Which message each leaves selected, counted from the last.
const fromLast = (reach) => (reach.startsWith('k,') ? 14 : reach.includes('before the last') ? 1 : 0);

let loaded = false;
const shown = (n) => js(`document.querySelectorAll('#thread article.msg').length === ${n} && !!document.getElementById(${JSON.stringify(LAST.stream)})`);
const load = async (from = {}) => {
  st = { kind: 'one line', session: true, live: '', ...from };
  s.push(...Object.keys(parts));
  if (!loaded) await page.open(s.url);
  loaded = true;
  await until(() => shown((threadHTML().match(/<article /g) || []).length));
  await until(async () => (await js(`document.getElementById(${JSON.stringify(LAST.stream)}).textContent.length`)) > 0);
  await sleep(120);
  await still();
};
// view puts the page in a view of the t3 look at a size, with the
// keyboard in a column and the column at its end.
const view = async (m, w, h, id) => {
  if ((await js('innerWidth')) !== w || (await js('innerHeight')) !== h) await page.size(w, h);
  await page.asReader(`slk.pinned.view(${JSON.stringify(m)})`);
  await keysIn(id);
  await still(id);
  // Only as far as the end is: after a wheel that has nowhere to go, a
  // Chrome with the skipping clock's switches draws no more frames.
  const left = await js(`(() => { const s = document.getElementById('${id}'); return Math.round(s.scrollHeight - s.scrollTop - s.clientHeight); })()`);
  if (left) await wheel(left, id);
  await park();
};
const pick = async (id) => {
  // The theme is a setting slk keeps (the stub's, lib.mjs), which the
  // page reads again as its window gets the focus (settings.js).
  if (id) s.settings['page.theme'] = id;
  else delete s.settings['page.theme'];
  await js("(dispatchEvent(new Event('focus')), 0)");
  await until(() => js(`!!document.documentElement.style.getPropertyValue('--decor-room') === ${!!id}`));
  await sleep(150);
};

const only = process.env.SELECTED_ONLY ? new RegExp(process.env.SELECTED_ONLY) : null;
const results = [];
// cell runs one case: the column in a view at a size, the last message of
// a kind, got to one way; then before, if given (lines in the box, the
// typing line). A message that fits the column must be whole; one that
// does not shows its start.
async function cell({ col, m, w, h, kind = 'one line', reach, theme = '', session = true, lines = 0, live = '', shot = '', look = '' }) {
  const id = col === 'thread' ? 'stream' : 'chan-stream';
  const name = `${w}x${h} ${m} view${look ? ` in the ${look} look` : ''}, ${col}${theme ? ', a theme with a picture' : ''}${session ? '' : ', no Claude Code panel'}${lines ? `, ${lines} lines in the box` : ''}${live ? ', the typing line showing' : ''}: the last message ${kind === 'one line' || kind === 'several lines' ? `of ${kind}` : kind === 'edited' ? 'edited' : kind === 'taller than the column' ? kind : `with ${kind}`}, ${reach}`;
  if (only && !only.test(name)) return;
  await load({ kind, session, live });
  await view(m, w, h, id);
  if (look) {
    await page.key('e', { ctrl: true });
    await sleep(300);
    await view(m, w, h, id);
  }
  if ((await js(`document.getElementById('${id}').clientHeight`)) === 0) return void console.log(`n/a   ${name}: the ${col}'s column does not show`);
  if (lines) {
    await page.key('i');
    for (let i = 0; i < lines; i++) {
      await page.type(`Line ${i + 1} of what he writes.`);
      if (i < lines - 1) await page.key('Enter', { shift: true });
    }
    await page.key('Escape');
    await still(id);
  }
  await reaches[reach](id);
  await sleep(120);
  await still(id);
  await park();
  await sleep(120);
  const w0 = await where(id);
  const fits = !!w0 && w0.height + 12 <= w0.room;
  results.push({ name, ...w0, fits });
  console.log(`${whole(w0) ? 'ok   ' : fits ? 'CUT  ' : 'tall '} ${name}: ${short(w0)}${w0 ? `; ${w0.gap} px above the end, the message ${w0.height} px in ${w0.room} px, the foot is ${w0.by}${w0.decor ? `, the theme's room ${w0.decor}` : ''}, bar ${w0.bar || 'none'}` : ''}`);
  if (shot) await page.shot(`${shot}.png`);
  // G is the column's end whatever the message's height; j onto a message
  // taller than the column shows its start, to read it from there.
  if (kind === 'taller than the column' && reach.startsWith('G')) check(`${name}: the column is at its end`, !!w0 && !fits && w0.last && w0.gap < 1, w0);
  else if (kind === 'taller than the column') check(`${name}: it shows its start, to read it from there`, !!w0 && !fits && w0.last && w0.above >= -0.5 && w0.above < 60, w0);
  else check(`${name}: it is whole, above ${w0?.by || 'the foot'} and under the stream's top edge`, fits && whole(w0) && w0.fromLast === fromLast(reach) && w0.act, w0);
  if (look) {
    await page.key('e', { ctrl: true });
    await sleep(300);
  }
  if (lines) {
    await page.key('i');
    await js("(document.getElementById('box').select(), 0)");
    await page.key('Backspace');
    await page.key('Escape');
    await still(id);
  }
}

const SIZES = [[1440, 900], [1100, 900], [760, 900], [1440, 520]];
const REACHES = Object.keys(reaches);
const SLUG = Object.fromEntries(REACHES.map((r, i) => [r, ['G', 'j-to-the-last', 'j-to-the-one-before', 'k-up'][i]]));
// The gate's cells, all of them among the whole set's: by G and by j down
// to the last message in both columns at the three widths, the Claude
// Code panel there and gone, the last message of one line and of several;
// and the two steps that stop by the message's margin alone, j to the one
// before the last and k past the top edge.
const [G, J_LAST, J_BEFORE, K_UP] = REACHES;
const thread = { col: 'thread', m: 'thread', h: 900 };
const channel = { col: 'channel', m: 'slack', h: 900 };
const GATE = [
  { ...thread, w: 1440, reach: G, kind: 'several lines' },
  { ...thread, w: 1440, reach: J_LAST },
  { ...thread, w: 1440, reach: J_BEFORE },
  { ...thread, w: 1440, reach: K_UP },
  { ...thread, w: 1440, reach: J_LAST, session: false },
  { ...thread, w: 1100, reach: G },
  { ...thread, w: 1100, reach: J_LAST },
  { ...thread, w: 760, reach: G, session: false },
  { ...thread, w: 760, reach: J_LAST },
  { ...channel, w: 1440, reach: G },
  { ...channel, w: 1440, reach: J_LAST, kind: 'several lines' },
  { ...channel, w: 1100, reach: J_LAST },
  { ...channel, w: 760, reach: G },
];
async function everyCell() {
  // Every size, both columns, each way to the foot: a one-line message.
  for (const [w, h] of SIZES) {
    for (const col of ['thread', 'channel']) {
      for (const reach of REACHES) await cell({ col, m: col === 'thread' ? 'thread' : 'slack', w, h, reach, shot: w === 1440 && h === 900 && col === 'thread' ? `selected-whole-1440-thread-${SLUG[reach]}` : '' });
    }
  }
  // The other look, where both columns always show.
  for (const col of ['thread', 'channel']) {
    for (const reach of REACHES) await cell({ col, m: 'thread', w: 1440, h: 900, reach, look: 'slk' });
  }
  // Every kind of last message, in both columns, by G and by j.
  for (const kind of Object.keys(KINDS).filter((k) => k !== 'one line')) {
    for (const col of ['thread', 'channel']) {
      if (kind === 'a replies line' && col === 'thread') continue;
      for (const reach of REACHES.slice(0, 2)) await cell({ col, m: col === 'thread' ? 'thread' : 'slack', w: 1440, h: 900, kind, reach });
    }
  }
  // The box holding four lines, the typing line, no Claude Code panel.
  for (const reach of REACHES) {
    await cell({ col: 'thread', m: 'thread', w: 1440, h: 900, reach, lines: 4 });
    await cell({ col: 'thread', m: 'thread', w: 1440, h: 900, reach, live: 'Claude is thinking...' });
    await cell({ col: 'thread', m: 'thread', w: 1440, h: 900, reach, live: 'Claude is thinking...', look: 'slk' });
    await cell({ col: 'thread', m: 'thread', w: 1440, h: 900, reach, session: false });
    await cell({ col: 'thread', m: 'thread', w: 760, h: 900, reach, session: false });
  }
  // A theme that draws a picture on the box, for which the box keeps room.
  await load();
  await view('thread', 1440, 900, 'stream');
  await pick('harbor-night');
  for (const [w, h] of SIZES) {
    for (const reach of REACHES) await cell({ col: 'thread', m: 'thread', w, h, reach, theme: 'harbor-night', shot: w === 1440 && h === 900 ? `selected-whole-1440-thread-theme-${SLUG[reach]}` : '' });
  }
  for (const reach of REACHES) {
    await cell({ col: 'thread', m: 'thread', w: 1440, h: 900, reach, theme: 'harbor-night', kind: 'several lines' });
    await cell({ col: 'thread', m: 'thread', w: 1440, h: 900, reach, theme: 'harbor-night', lines: 4 });
    await cell({ col: 'channel', m: 'slack', w: 1440, h: 900, reach, theme: 'harbor-night' });
  }
  await pick('');
}
if (process.env.PAGE_TEST_FULL === '1' || only) await everyCell();
else for (const c of GATE) await cell(c);

const cut = results.filter((r) => r.fits && !whole(r));
console.log(`INFO ${results.length} cells, ${cut.length} with a message that fits its column and is not whole${cut.length ? `: hidden by ${[...new Set(cut.map((r) => r.by))].join(', ')}; the most ${Math.max(...cut.flatMap((r) => Object.values(r.under).filter((v) => v !== null)))} px` : ''}`);
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: gate skips areas=thread
