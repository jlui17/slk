// What the questions-*.mjs checks share: a stub slk whose channel has a
// message for every question the page asks, the way to open each
// question, and the ways to lose what it asks about. The checks walk
// slk.ask's own registry (slk.ask.kinds), so a question added later is
// walked once it has an opener here; until then they fail, naming it.
// Every action POST the stub takes is recorded. Invented content only.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { stub, browser, check, sleep, esc, fixture, shots } from '../lib.mjs';

export { check, sleep, shots };

const P = '1796290860.000100';
const R = '1796291880.000100'; // two images
const M = '1796292720.000100'; // made the reader's own below
const T = '1796293800.000100'; // a held image
const THREAD = `C1/${P}`;
const HASH = '<span class="g" aria-hidden="true">#</span>';
const fx = (name) => fs.readFileSync(fixture('merged', 'nothread', name), 'utf8');
const threadHTML = fs.readFileSync(fixture('files', 'thread.html'), 'utf8')
  .replace(`<article class="msg" id="m-${M}"`, `<article class="msg own" id="m-${M}"`);
const article = (html, id) => html.match(new RegExp(`<article class="msg[^"]*" id="${id.replace(/\./g, '\\.')}".*?</article>`, 's'))[0];
const held = article(threadHTML, `m-${T}`).replace(`id="m-${T}"`, 'id="c-8.0"');
const cardHTML = article(fs.readFileSync(fixture('button', 'thread.html'), 'utf8'), 'm-1764927660.000100');
const card = cardHTML.replace('id="m-1764927660.000100"', 'id="c-7.0"');
// The reader's own message with a button Slack has confirm first.
const ownCard = cardHTML.replace('<article class="msg"', '<article class="msg own"').replace('id="m-1764927660.000100"', 'id="c-9.0"');
const mention = '<article class="msg" id="c-5.0"><time class="time" title="Today">11:52<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Owen Pike</span></div><div class="body"><p>Notes are in <button type="button" class="mention" data-channel="C7" data-name="launch-retro">#launch-retro</button>.</p></div></div></article>';
const ownPreview = '<article class="msg own" id="c-6.0"><time class="time" title="Today">11:58<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Sam Reyes</span></div><div class="body"><p>Release notes: <a href="https://notes.example/r12" target="_blank" rel="noopener noreferrer">notes.example/r12</a></p><div class="att"><b>Release 12</b><p>What changed in the kiosk app.</p></div></div></div></article>';
const filler = (i) => `<article class="msg" id="c-3.${i}"><time class="time" title="Today">10:${String(i).padStart(2, '0')}<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Rafa Linde</span></div><div class="body"><p>Filler line ${i} about the dock schedule and the bike racks.</p></div></div></article>`;
const WS = [['T1', 'Tidewater Bikes', 'TB'], ['T2', 'Harbor Loop Co-op', 'HL'], ['T3', 'Pier Nine', 'PN']];
const draftRow = (i) => `<article class="vrow drow" data-key="Dr${i}" data-shown="s${i}"><div class="where" role="button"><span class="conv"><span class="cn">#kiosk-app</span></span><span class="when">${i}m</span></div><div class="body"><p>Draft ${i} about the pier signs and the rental kiosks.</p></div></article>`;

const defaults = () => ({
  thread: true, // slk shows the thread
  fillers: 30, // the conversation's filler messages above the questions' own
  view: '', // the view slk shows in place of the conversation: '', 'drafts', 'apphome', 'activity' or 'threads'
  under: false, // the conversation's messages stay in the channel part under the view
  conv: 'C1', // the conversation slk shows
  drop: new Set(), // ids of messages and drafts slk no longer shows
  emojiGrid: false, // the emoji picker finds 96 emoji, not 3
  delay: 0, // how long slk takes to answer message-more and a join
  heldHost: '', // the host the held image comes from, when not its own
  pending: false, // slk leaves every answer pending, as while Slack answers
  eyes: '', // the mention's :eyes: reaction: '' none, 'false' others', 'true' his own too
  outcomes: [], more: null, forwardGen: 0, shortcuts: '', card: '', emojiGen: 0,
  grow: '', // lines an edit of c-6 adds to its text, above its preview
  listRows: '', // rows the list's channel section shows after its own
  listName: '', // the workspace name the list's header shows, '' the fixture's
  presence: '', // the presence part (the list's foot), '' none
  imgHold: null, // a promise: an image's bytes wait until it settles
  blocked: '', // the channel box's note of why the channel takes no messages
  mentionAbove: '', // HTML slk draws in the mention's message, above its text
  mentionBelow: '', // and below it
});
export const state = defaults();

// Pictures whose bytes the check sends (img/png-NAME): the request waits
// until pictureHeader sends a PNG's header, which gives its size, and no
// more, as a slow network delivers a picture: the browser lays it out at
// that size and its load event has not come.
const pictures = new Map(); // NAME -> its response, waiting
export function pictureHeader(name, width, height) {
  const res = pictures.get(name);
  if (!res) return false;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8 bits a sample
  ihdr[9] = 2; // RGB
  const chunk = Buffer.concat([Buffer.from('IHDR'), ihdr]);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(13);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(chunk) >>> 0);
  res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
  // Chrome takes the size once it sees where the pixels begin: the start
  // of the first IDAT chunk, whose bytes never come.
  const idat = Buffer.alloc(8);
  idat.writeUInt32BE(4096);
  idat.write('IDAT', 4);
  res.write(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), len, chunk, crc, idat, Buffer.from([0x78, 0x9c])]));
  return true;
}

const channelHTML = () => {
  if (state.view && !state.under) return `<div class="msgs" data-team="" data-thread=""><p class="empty">slk is showing ${state.view}.</p></div>`;
  if (state.conv !== 'C1') return '<div class="msgs" data-team="T1" data-thread="C2/"><article class="msg" id="c-1.0"><time class="time" title="Today">9:00<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Mei-Lin Castell</span></div><div class="body"><p>The launch list is pinned.</p></div></div></article></div>';
  const heldNow = state.heldHost ? held.replaceAll('tiles.example', state.heldHost) : held;
  const eyes = state.eyes ? mention.replace('</p></div>', `</p><div class="reacts"><button type="button" class="react" data-emoji="eyes" title=":eyes:" aria-pressed="${state.eyes}"><span class="emoji">👀</span>${state.eyes === 'true' ? 4 : 3}</button></div></div>`) : mention;
  const withPicture = eyes.replace('<div class="body">', '<div class="body">' + state.mentionAbove).replace('</p></div></div></article>', '</p>' + state.mentionBelow + '</div></div></article>');
  let body = Array.from({ length: state.fillers }, (_, i) => filler(i)).join('') + withPicture + (state.grow ? ownPreview.replace('</p><div class="att">', '</p>' + state.grow + '<div class="att">') : ownPreview) + card + heldNow + ownCard;
  for (const id of state.drop) if (id.startsWith('c-')) body = body.replace(article(body, id), '');
  return fx('channel.html').replace(/<\/div>$/, body + '</div>');
};
const parts = {
  list: () => (state.view === 'drafts' ? fs.readFileSync(fixture('views', 'list-drafts.html'), 'utf8') : fx('list.html').replace('</section>', state.listRows + '</section>').replace(/(<h2 class="ws">)[^<]*/, (m, h2) => (state.listName ? h2 + esc(state.listName) : m))),
  workspaces: () => '<div class="wss">' + WS.map(([id, name, ini], i) => `<button type="button" class="wsrow" tabindex="-1" data-team="${id}" data-key="${i + 1}"${id === 'T1' ? ' aria-current="true"' : ''}><span class="ini" aria-hidden="true">${ini}</span><span class="nm">${esc(name)}</span><kbd>${i + 1}</kbd></button>`).join('') + '</div>',
  'channel-head': () => fx('channel-head.html'),
  channel: channelHTML,
  'channel-box': () => fx('channel-box.html').replace('data-blocked=""', `data-blocked="${esc(state.blocked)}"`),
  head: () => (state.thread ? '<div class="head-in" data-title="Thread in #kiosk-app"><span class="where">#kiosk-app</span><span class="chan">Thread from Ines Okafor</span></div>' : fx('head.html')),
  thread: () => (state.thread ? threadHTML : fx('thread.html')),
  box: () => (state.thread ? `<div data-team="T1" data-thread="${THREAD}" data-draft="" data-hold="" data-acks="" data-blocked="" data-also="Also send to #kiosk-app"></div>` : fx('box.html')),
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>',
  more: () => {
    const a = state.more;
    if (!a) return '';
    const preview = a.ts === '6.0' ? '<li data-preview="1" data-url="https://notes.example/r12">Release 12</li>' : '';
    return `<div data-id="${esc(a.id)}" data-message="${esc(a.ts)}" data-pieces="d1" data-tab="true" data-pane="true" data-own="${a.ts === '6.0'}"><ul class="pieces"></ul><ul class="links"></ul><ul class="reacted"></ul><ul class="previews">${preview}</ul></div>`;
  },
  forward: () => (state.forwardGen ? `<i data-team="T1" data-gen="${state.forwardGen}"></i>` : ''),
  live: () => `<div class="live"><p data-place="T1 C1/"></p><p data-place="T1 ${THREAD}"></p></div>`,
  commands: () => `<div data-workspace="Tidewater Bikes"><i data-col="channel" data-place="T1 C1/" data-where="in #kiosk-app"></i><i data-col="thread" data-place="T1 ${THREAD}" data-where="in #kiosk-app"></i></div>`,
  jump: () => '<i data-team="T1" data-gen="1" data-wait="300"></i>',
  'view-drafts': () => (state.view === 'drafts'
    ? `<div class="vw" data-view="drafts" data-team="T1"><header class="head-in" data-title="Drafts"><span class="chan">Drafts</span><span class="count">24 drafts</span></header><div class="vlist">${Array.from({ length: 24 }, (_, i) => i + 1).filter((i) => !state.drop.has(`Dr${i}`)).map(draftRow).join('')}</div></div>`
    : ''),
  'view-activity': () => (state.view === 'activity' ? fs.readFileSync(fixture('views', 'view-activity.html'), 'utf8') : ''),
  'view-threads': () => (state.view === 'threads' ? fs.readFileSync(fixture('views', 'view-threads.html'), 'utf8') : ''),
  shortcuts: () => state.shortcuts,
  // The Inbox (inbox.js), a view of the page's own: drawn only once opened.
  inbox: () => fs.readFileSync(fixture('inbox', 'inbox.html'), 'utf8'),
  profile: () => state.card,
  presence: () => state.presence,
  emoji: () => (state.emojiGen ? `<i data-gen="${state.emojiGen}"></i>` : ''),
  // An app's Home, long enough to scroll its question out of view.
  'view-apphome': () => (state.view === 'apphome'
    ? [...state.drop].reduce((h, key) => h.replace(new RegExp(`<div class="vrow hrow" data-key="${key}"[^>]*>.*?</div>`), ''), fs.readFileSync(fixture('apps', 'apphome.html'), 'utf8'))
      .replace('<div class="hblock"><div class="context">', Array.from({ length: 30 }, (_, i) => `<div class="hblock"><div class="bk"><p>Report ${i} about a kiosk on the pier.</p></div></div>`).join('') + '<div class="hblock"><div class="context">')
    : ''),
};
const all = [...Object.keys(parts), 'session'];

// The page's housekeeping, which is no answer to a question.
const housekeeping = new Set(['look', 'draft', 'jump-list', 'complete-list', 'forward-list', 'message-more', 'emoji-list', 'shortcut-list', 'people-list']);

// P1.5: whether the page shows the t3 look's Slack view, as setup found it.
export const t3Slack = { on: false };

export async function setup(name, { quietThroughout = false } = {}) {
  const log = fs.createWriteStream(path.join(shots, `${name}-posts.jsonl`));
  let cell = '';
  const s = await stub({
    // state.pinned, once a check sets it, is the pinned sidebar slk
    // serves ('' for none); else the stub's day of pinned threads.
    // state.session, once a check sets it, is the Claude Code panel's
    // part; else slk serves none.
    part: (n) => (n === 'session' && state.session !== undefined ? state.session : n === 'pinned' && state.pinned !== undefined ? state.pinned : parts[n]?.()),
    parts: all,
    answersMovers: true, // every action gets its outcome below, some late (state.delay)
    action(b, res) {
      res.statusCode = 202;
      res.end();
      log.write(JSON.stringify({ cell, post: b }) + '\n');
      const answer = (fn) => (state.delay ? setTimeout(fn, state.delay) : fn());
      if (b.type === 'message-more') {
        return answer(() => {
          state.more = { id: b.id, ts: b.message };
          state.outcomes.push([b.id, 'done']);
          s.answered++;
          s.push('more', 'outcomes');
        });
      }
      if (b.type === 'forward-list') {
        state.forwardGen++;
        state.outcomes.push([b.id, 'done']);
        return s.push('forward', 'outcomes');
      }
      if (b.type === 'emoji-list') {
        state.emojiGen++;
        state.outcomes.push([b.id, 'done']);
        return s.push('emoji', 'outcomes');
      }
      if (b.type === 'shortcut-list') {
        state.shortcuts = fs.readFileSync(fixture('apps', 'shortcuts.html'), 'utf8');
        state.outcomes.push([b.id, 'done']);
        return s.push('shortcuts', 'outcomes');
      }
      if (b.type === 'profile') {
        state.card = `<div class="pcard" data-id="${esc(b.id)}" data-team="T1" data-user="U3" data-name="Owen Pike" data-email="true" data-huddle="true" data-url="https://tidewater.slack.com/team/U3"><div class="pc-head"><h2 class="pc-name">Owen Pike</h2></div><p class="pc-sub">@owen</p></div>`;
        state.outcomes.push([b.id, 'done']);
        return s.push('profile', 'outcomes');
      }
      if (b.type === 'open-mentioned-channel' && !b.join) {
        return answer(() => {
          state.outcomes.push([b.id, 'refused', 'You are not in that channel. slk joins it only after you confirm.']);
          s.answered++;
          s.push('outcomes');
        });
      }
      // Every other action is refused, so nothing the page draws while
      // it waits (Deleting, Sending) outlives the cell; or left pending.
      state.outcomes.push(state.pending ? [b.id, 'pending'] : [b.id, 'refused', 'The check refused it.']);
      s.push('outcomes');
    },
    other(n, req, res) {
      const u = new URL(n, 'http://x/');
      if (req.method === 'GET' && u.pathname === '/forward') {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ rows: [['C2', 'launches'], ['C4', 'field-ops']].map(([id, nm]) => ({ id, group: 'rest', unread: false, html: `${HASH}<span class="nm">${esc(nm)}</span>`, name: `#${nm}` })) }));
        return true;
      }
      if (req.method === 'GET' && u.pathname.startsWith('/img/png-')) {
        pictures.set(u.pathname.slice('/img/png-'.length), res);
        return true;
      }
      if (req.method === 'GET' && u.pathname.startsWith('/img/')) {
        // An image's bytes wait while state.imgHold (a promise) stands.
        Promise.resolve(state.imgHold).then(() => {
          res.setHeader('Content-Type', 'image/svg+xml');
          res.setHeader('Cache-Control', 'no-store');
          res.end('<svg xmlns="http://www.w3.org/2000/svg" width="720" height="480"><rect width="720" height="480" fill="#dfe6ec"/></svg>');
        });
        return true;
      }
      if (u.pathname === '/emoji') {
        res.setHeader('Content-Type', 'application/json');
        // A full grid on ask (state.emojiGrid), so a picker that moves
        // puts another emoji under a resting pointer.
        const few = [['tada', '🎉'], ['zap', '⚡'], ['eyes', '👀']];
        const grid = state.emojiGrid ? Array.from({ length: 96 }, (_, i) => [`e${i}`, String.fromCodePoint(0x1F600 + (i % 64))]) : few;
        res.end(JSON.stringify({ used: 0, emoji: grid.map(([name, glyph]) => ({ name, react: name, html: glyph })) }));
        return true;
      }
      if (n.startsWith('jump?')) {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ team: 'T1', rows: [] }));
        return true;
      }
      return false;
    },
  });
  s.answered = 0;
  const page = await browser({ width: 1440, height: 900, quietThroughout });
  await page.open(s.url);
  const { js } = page;
  const h = { s, page, js, width: 1440, height: 900 };
  h.cell = (c) => (cell = c);
  // frame waits until the page has drawn two frames: slk.ask scrolls a
  // question into view once more on the frame after it opens.
  h.frame = () => js('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');
  h.until = async (fn, ms = 3000) => {
    for (const t0 = Date.now(); Date.now() - t0 < ms;) {
      if (await fn()) return true;
      await sleep(20);
    }
    return false;
  };
  await h.until(() => js('!!document.getElementById("c-6.0")'), 10000);
  t3Slack.on = await js("document.documentElement.dataset.look === 't3' && frameEl.dataset.view === 'slack'");
  // Every slk.ask call and what it answered, so a check sees a question
  // that never opened.
  await js(`(() => {
    const ask = slk.ask;
    window.asked = [];
    slk.ask = Object.assign((spec) => { const r = ask(spec); asked.push([spec.kind, r]); return r; }, ask);
  })()`);
  // aim clicks the first element sel finds, scrolled into view (block),
  // once two frames show the point it clicks lands on it: a note from an
  // earlier cell's refusal can still move it between the measure and the
  // click. With over, what is over it (a picker's shade) takes the click,
  // as it would the user's, once the element holds still.
  h.aim = async (sel, { block = 'center', over = false } = {}) => {
    const where = `(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + Math.min(4, r.width / 2), r.top + r.height / 2]; })()`;
    for (let i = 0; i < 20; i++) {
      const at = await js(`(() => { document.querySelector(${JSON.stringify(sel)})?.scrollIntoView({ block: '${block}' }); return ${where}; })()`);
      if (!at) throw new Error('nothing matches ' + sel);
      await h.frame();
      const still = JSON.stringify(await js(where)) === JSON.stringify(at);
      const on = await js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && e.contains(document.elementFromPoint(${at[0]}, ${at[1]})); })()`);
      if (still && (on || over)) return page.mouse(at[0], at[1], true);
      await sleep(50);
    }
    throw new Error('the click never lands on ' + sel);
  };
  h.kinds = () => js('[...slk.ask.kinds.keys()]');
  h.isOpen = (k) => js(`!!slk.ask.kinds.get(${JSON.stringify(k)})?.open()`);
  h.openLayers = () => js('slk.layers.filter((l) => l.open()).map((l) => l.name)');
  h.press = async (k) => {
    if (k.startsWith('Ctrl+')) return page.key(k.slice(5).toLowerCase(), { ctrl: true });
    if (!k.startsWith('Alt+')) return page.key(k);
    const c = k.slice(4).toLowerCase();
    await page.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: c, code: `Key${c.toUpperCase()}`, windowsVirtualKeyCode: c.toUpperCase().charCodeAt(0), modifiers: 1 });
    await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: c, code: `Key${c.toUpperCase()}`, windowsVirtualKeyCode: c.toUpperCase().charCodeAt(0), modifiers: 1 });
  };
  h.sel = (id) => page.asReader(`(() => { const el = document.getElementById(${JSON.stringify(id)}); slk.focusColumn?.(el.closest('.stream-in')); select(el); el.scrollIntoView({ block: 'center' }); document.activeElement?.blur?.(); slk.keyline(); })()`);
  h.line = () => js(`[...document.getElementById('hints').children].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))`);
  h.focus = () => js(`(() => { const a = document.activeElement; const q = slk.ask.current(); if (!a || a === document.body) return 'body'; const all = q ? [...q.answers, q.dismiss] : []; const i = all.findIndex((x) => x.button === a); return i >= 0 ? 'answer:' + all[i].label : a.tagName.toLowerCase() + '.' + a.className; })()`);
  // table is the open question's answers as the check reads them.
  h.table = () => js(`(() => { const q = slk.ask.current(); if (!q) return null; return { kind: q.kind, answers: q.answers.map((a) => ({ key: a.key || '', label: a.label, sends: a.sends, button: !!a.button })), dismiss: { label: q.dismiss.label, button: !!q.dismiss.button } }; })()`);
  // keep holds the open question's buttons, so a check can click them
  // after the question is gone.
  h.keep = () => js(`(() => { const q = slk.ask.current(); window.kept = q ? [...q.answers, q.dismiss].map((a) => a.button).filter(Boolean) : []; window.qel = q?.el; return kept.length; })()`);
  // gone says the question kept is over: its layer is closed and its
  // element is off the page or not drawn.
  h.gone = (kind) => js(`!slk.ask.kinds.get(${JSON.stringify(kind)}).open() && !(window.qel?.isConnected && qel.getClientRects().length)`);
  h.posts = () => s.posts.length;
  h.since = (n) => s.posts.slice(n).filter((p) => !housekeeping.has(p.type));
  h.blur = () => page.asReader('document.activeElement?.blur?.()');
  h.closeAll = async () => {
    await page.endHold(); // a refusal or slk's change held the keys
    for (let i = 0; i < 6 && (await h.openLayers()).length; i++) {
      await page.endHold(); // a hold takes the Esc that would close the layer
      await h.blur();
      await page.key('Escape');
      await sleep(20);
    }
  };
  h.size = async (w, height = 900) => {
    if (h.width === w && h.height === height) return;
    [h.width, h.height] = [w, height];
    await page.size(w, height);
  };
  // reset puts slk and the page back to a cell's start: the width, a
  // thread open or not, the view slk shows, every message back, no layer
  // open, no note.
  // caughtUp waits until every part the page shows is at the version the
  // stub last told: what slk said of the page's last requests is drawn.
  // Each try reads the stub's versions anew: a post the cell before left
  // to come (a draft saved after its last key) may move one meanwhile.
  // After a reload the page reads a snapshot, every part at its version,
  // so a part may be seen past the commit that last changed it.
  const behind = () => js(`(() => { const told = ${JSON.stringify(s.versions)}; return [...slk.parts].filter(([n, p]) => n in told && p.seen < told[n]).map(([n, p]) => n + ' at ' + p.seen + ', told ' + told[n]); })()`);
  h.caughtUp = (ms = 5000) => h.until(async () => !(await behind()).length, ms);
  h.reset = async ({ width = 1440, thread = true, view = '', under = false } = {}) => {
    await h.closeAll();
    // A hold from the cell before (typing, then slk moved the field) ends
    // as the reader ends it: Esc.
    await page.endHold();
    // A key may have zoomed the thread (t) or hidden the list (Ctrl+B).
    await js("slk.cover?.(null); notes.clear(); window.asked = []; if (slk.zoomed?.()) document.querySelector('#head .zoom')?.click(); document.getElementById('frame').classList.remove('list-hidden')");
    // P1.5: in the t3 look's Slack view an Esc puts the keyboard in the
    // pinned sidebar, and Enter there on the Slack row in Slack's list;
    // each cell starts with it in the columns.
    await js('slk.pinnedList?.leave?.(); slk.list?.leave?.()');
    await page.cdp('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
    Object.assign(state, defaults(), { thread, view, under });
    s.push(...all);
    await h.size(width);
    // Every part the page shows is at the version the stub last told.
    const drawn = () => js(`(() => ({
      thread: !!document.querySelector('#thread .msgs')?.dataset.thread,
      rows: !!document.querySelector('.vin .vrow'),
      c6: !!document.getElementById('c-6.0'),
      layers: slk.layers.filter((l) => l.open()).map((l) => l.name),
    }))()`);
    const ok = await h.until(async () => {
      if ((await behind()).length) return false;
      const d = await drawn();
      return d.thread === thread && d.rows === !!view && (!!view || d.c6) && !d.layers.length;
    }, 5000);
    if (!ok) throw new Error(`the page did not reset: ${JSON.stringify({ behind: await behind(), ...(await drawn()) })}`);
    // Text a cell typed stays in its box through the parts pushed again:
    // each cell starts with empty boxes.
    await js("for (const t of document.querySelectorAll('#col-chan textarea, #box')) t.value = ''");
    await h.blur();
    // The reset moved the keyboard's place with no act of the reader's,
    // and slk changed the columns by no one's request: he looks at each
    // column with his own key (Shift), and Esc approves it where the keys
    // hold (page.js, approved), as he would.
    await page.asReader('0');
    await page.endHold();
    if (thread) {
      await page.asReader("(slk.focusColumn(document.getElementById('thread')), 0)");
      await page.endHold();
    }
    await page.asReader("(slk.focusColumn(document.getElementById('channel')), 0)");
    await page.endHold();
    // A click of the cell before on a control in the list (the workspace
    // menu) put the keys in the list; the reader goes back to the messages
    // with l, as in slk.
    if (await js('!!slk.list?.active()')) await page.key('l');
  };
  return h;
}

// keyCaps is the keys of a hint, as the key line draws them.
export const hintKeys = (line) => line.map((t) => t.split(' ')[0]);

// openers: how a user opens each question, on which target, and
// whether it opens on slk's answer (late). A question in slk.ask.kinds
// with no opener here fails the checks by name.
export const openers = {
  delete: { target: 'c-6.0', open: async (h) => { await h.sel('c-6.0'); await h.press('D'); } },
  'remove-preview': { target: 'c-6.0', late: true, open: async (h) => { await h.sel('c-6.0'); await h.press('x'); } },
  'load-images': { target: 'c-8.0', open: async (h) => { await h.sel('c-8.0'); await h.press('I'); } },
  hide: {
    target: 'c-5.0',
    open: async (h) => {
      await h.sel('c-5.0');
      // The reader's own clicks (page.asReader); : is the command line.
      await h.page.asReader("document.querySelector('#chan-head .cmd-more').click()");
      await h.until(() => h.js("[...document.querySelectorAll('.cmd-menu .cmd-item')].some((b) => b.textContent.startsWith('Hide'))"));
      await h.page.asReader("[...document.querySelectorAll('.cmd-menu .cmd-item')].find((b) => b.textContent.startsWith('Hide')).click()");
    },
  },
  join: {
    target: 'c-5.0', late: true,
    open: async (h) => {
      await h.blur();
      await h.aim('#c-5\\.0 button.mention');
    },
  },
  confirm: {
    target: 'c-7.0',
    open: async (h) => {
      await h.blur();
      await h.aim('#c-7\\.0 button.press[data-confirm-title]');
    },
  },
  'view-question': {
    target: 'Dr1', view: 'drafts', other: '.vin .vrow[data-key="Dr2"] .body p',
    open: async (h) => {
      // A click selects the row whatever an earlier cell left selected.
      await h.js('slk.list?.leave?.()');
      const n = h.s.posts.length;
      await h.aim('.vin .vrow[data-key="Dr1"] .body p');
      // The click also opens the draft (drafts-open), which moves the
      // keys: slk refusing it holds them, and while slk leaves it pending
      // the keys wait for it. He goes on from either, once the page has
      // slk's answer.
      await h.until(() => h.s.posts.slice(n).some((p) => p.type === 'drafts-open'));
      await h.caughtUp();
      await h.page.endHold();
      if (await h.js('!!slk.chosen()?.waiting')) await h.page.key('Escape');
      await h.blur();
      await h.press('d');
    },
  },
  // A click on an App Home button that asks first opens its question.
  'apphome-confirm': {
    target: 'acts/close-all', view: 'apphome', other: '.vin .hrow[data-key="acts/when"] .hnote',
    open: async (h) => {
      await h.js('slk.list?.leave?.()');
      await h.aim('.vin .hrow[data-key="acts/close-all"] .hbtn');
    },
  },
  'forward-ask': {
    // Its panel is centred over the page and, beside the pinned sidebar
    // (the t3 look), covers the start of the channel's messages: a click
    // on another message is below it.
    target: 'c-6.0', panel: true, otherBlock: 'end',
    open: async (h) => {
      await h.sel('c-6.0');
      await h.press('F');
      await h.until(() => h.js("document.querySelectorAll('.forward-shade .jump-row').length > 0"));
      await h.page.key('Enter');
    },
  },
  // Settings' question before a theme's file is deleted (settings.js):
  // D on the first custom theme's tile, with the fixture's theme files in
  // slk's folders. It is asked in Settings' panel, over the page, about a
  // theme file: no message or row of a column is its target.
  'settings-remove': {
    target: 'theme:harbor-night', panel: true, file: 'harbor-night',
    other: '.st-panel [data-stop="theme:paper-light"]',
    open: async (h) => {
      h.s.themes = themeFiles;
      await h.js('slk.themes.load()');
      await h.blur();
      await h.press(',');
      for (const k of ['Home', 'j', 'j', 'j', 'D']) await h.press(k);
    },
  },
};
// The fixture's theme files, as slk answers about them (fixture/themes).
const themeFiles = JSON.parse(fs.readFileSync(fixture('themes', 'answer.json'), 'utf8'));

// targetEl is the element a question's target is, in JS.
export const targetEl = (o) => (o.view ? `document.querySelector('.vin .vrow[data-key="${o.target}"]')` : `document.getElementById('${o.target}')`);

// opened opens kind's question and waits until it shows.
export async function opened(h, kind) {
  await openers[kind].open(h);
  const ok = await h.until(() => h.isOpen(kind));
  // What slk says of the opener's own requests (a row's open, refused)
  // lands before the question is measured, not between that and a click.
  await h.caughtUp();
  await h.frame();
  return ok;
}


// isAnswer says a POST is an answer some question sends (sends: the
// action types the questions' tables name). A join asked with no yes is
// the join question's opener, not its answer.
export const isAnswer = (p, sends) => sends.has(p.type) && !(p.type === 'open-mentioned-channel' && !p.join);

// The action types every question's answers send, from the tables of
// the questions a check has opened.
export const sends = new Set();
export async function readTable(h) {
  const t = await h.table();
  for (const a of t?.answers || []) sends.add(a.sends);
  return t;
}

// wheel turns the mouse wheel over the middle of el (a selector) by dy.
async function wheel(h, sel, dy) {
  const [x, y] = await h.js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  await h.page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: dy });
}
const streamOf = (o) => (o.view ? '.vstream' : '#chan-stream');

// clip puts the open question's top share of its height above its
// column's bottom edge, the rest cut off by the column, with its message
// still on screen: by a scroll, or where its column cannot scroll that
// far (the first row of a view), by a shorter window.
async function clip(h, o, share) {
  const want = `(() => { const s = document.querySelector('${streamOf(o)}'); const r = slk.ask.current().el.getBoundingClientRect(); return s.getBoundingClientRect().bottom - ${share} * r.height + ${share ? 0 : 2} - r.top; })()`;
  await h.js(`(() => { const s = document.querySelector('${streamOf(o)}'); s.scrollTop -= ${want}; })()`);
  const left = await h.js(`slk.ask.current() ? ${want} : 0`);
  if (Math.abs(left) > 1) await h.size(h.width, Math.round(h.height - left));
}

// losses: the ways to lose what a question asks about. start is the
// cell's starting point, applies says the loss can happen to the kind's
// question, run makes it happen. late: the loss can come while slk's
// answer is on its way, for a question that opens on it. question: the
// loss measures the open question itself, so only a question has it.
// stays says that for this question run takes nothing away: the cell
// says the question stays open and still answers.
// A question about a theme file (o.file: Settings' panel, over the page)
// loses its file when slk's answer about the themes drops it, or when
// Settings' cursor leaves its tile. What a column shows is under the
// panel and takes nothing from it: Settings is the same at every width
// and stays open over a thread, a conversation or a cover that slk or a
// script brings under it, and so does the question.
export const losses = [
  {
    name: 'the window narrows to 760 and widens again', start: { width: 1440, thread: true }, late: true,
    // P1.5 and P1.6 joined: in the t3 look's Slack view a narrow window
    // shows the keyboard's column (P1.5's rooms), and no rule moves the
    // keyboard to the thread there, so narrowing takes no message of the
    // conversation (c-) away. Nor a view's row (Drafts, an App Home): the
    // view keeps its keys beside an open thread (views.js, here), so it
    // is the column shown. Those cells run and say the question stays.
    applies: (o) => !o?.file && (!t3Slack.on || !String(o?.target ?? '').startsWith('c-')),
    stays: (o) => t3Slack.on && !!o?.view,
    run: async (h, o, late) => {
      await h.size(760);
      await h.until(() => h.js('!document.getElementById("frame").classList.contains("wide")'));
      await sleep(100);
      // While slk's answer is on its way, the page stays narrow for it.
      if (!late) await h.size(1440);
    },
  },
  ...[1100, 760].map((w) => ({
    name: `slk opens a thread at ${w}`, start: { width: w, thread: false }, late: true,
    // P1.5: in the t3 look's Slack view a thread slk opens under 1180 px
    // shows beside or after the conversation the keyboard is in (spec 8),
    // so it takes no message away there.
    applies: (o) => !t3Slack.on && !o?.file,
    run: async (h) => {
      state.thread = true;
      h.s.push('head', 'thread', 'box');
    },
  })),
  {
    name: 'slk switches the conversation', start: { width: 1440, thread: true }, late: true,
    applies: (o) => !o?.file,
    run: async (h, o) => {
      if (o.view) state.view = '';
      else state.conv = 'C2';
      h.s.push('list', 'channel', ...(o.view ? [`view-${o.view}`] : []));
    },
  },
  {
    name: 'a part update removes its target', start: { width: 1440, thread: true }, late: true,
    run: async (h, o) => {
      if (o.file) {
        // slk's answer about the themes no longer lists the file, as
        // after another page deleted it: this page reads the themes again
        // as its window gets the focus (settings.js).
        h.s.themes = { ...themeFiles, themes: themeFiles.themes.filter((x) => x.id !== o.file) };
        return h.js("(dispatchEvent(new Event('focus')), 0)");
      }
      state.drop.add(o.target);
      h.s.push(o.view ? `view-${o.view}` : 'channel');
    },
  },
  {
    name: 'a click selects another message', start: { width: 1440, thread: true }, late: true,
    run: async (h, o) => {
      const other = o.other || '#c-3\\.29 .time';
      await h.aim(other, { block: o.otherBlock || 'nearest', over: true });
    },
  },
  {
    // With a question open, the question has the key and k dismisses it;
    // while slk's answer is on its way, k moves the selection.
    name: 'k, the key that moves the selection', start: { width: 1440, thread: true }, late: true,
    run: async (h) => h.page.key('k'),
  },
  {
    name: 'the mouse wheel scrolls it out of view', start: { width: 1440, thread: true },
    applies: (o) => !o.panel,
    run: async (h, o) => {
      await wheel(h, streamOf(o), o.view ? 2400 : -1500);
    },
  },
  {
    name: 'a script scrolls it out of view', start: { width: 1440, thread: true }, late: true,
    applies: (o) => !o.panel,
    run: async (h, o) => {
      await h.js(`(() => { const s = document.querySelector('${streamOf(o)}'); s.scrollTop += ${o.view ? 1 : -1} * s.clientHeight * 1.5; })()`);
    },
  },
  {
    name: 'another question opens on another message', start: { width: 1440, thread: true },
    applies: (o) => !o.panel,
    run: async (h, o) => {
      if (o.view) {
        await h.aim(`#m-${M.replace('.', '\\.')} .time`);
        await h.press('D');
      } else {
        const id = o.target === 'c-7.0' ? 'c-9.0' : 'c-7.0';
        await h.aim(`#${id.replace('.', '\\.')} button.press[data-confirm-title]`);
      }
      await h.until(async () => (await h.openLayers()).length);
      await sleep(50);
      await h.page.key('Escape');
    },
  },
  {
    name: 'another question opens on the same message', start: { width: 1440, thread: true },
    applies: (o, kind) => kind === 'delete',
    target: 'c-9.0',
    open: async (h) => { await h.sel('c-9.0'); await h.press('D'); },
    run: async (h) => {
      await h.aim('#c-9\\.0 button.press[data-confirm-title]', { block: 'nearest' });
      await h.until(() => h.isOpen('confirm'));
      await sleep(50);
      await h.page.key('Escape');
    },
  },
  {
    // A menu takes the keys and the clicks while it is open, and moves
    // neither the selection nor the columns.
    name: 'the workspace menu opens by a click', start: { width: 1440, thread: true }, late: true,
    applies: (o) => !o.panel,
    run: async (h) => {
      await h.aim('#list .ws-pick', { block: 'nearest' });
      await h.until(() => h.js("slk.top()?.name === 'workspaces'"));
    },
  },
  // The column clips the question while its message stays selected and
  // on screen: a quarter of it shows, less than the half an answer
  // needs, or none of it does.
  ...[[0.25, 'a quarter of it shows above its column\'s bottom edge'], [0, 'its column\'s bottom edge cuts it off, its message on screen']].map(([share, name]) => ({
    name, start: { width: 1440, thread: true }, question: true,
    applies: (o) => !o.panel,
    run: (h, o) => clip(h, o, share),
  })),
  {
    // A pinch zoom shows the page's top left corner, the question
    // outside it, while the window keeps its size.
    name: 'a pinch zoom shows only the page\'s top left corner', start: { width: 1440, thread: true },
    applies: (o) => !o.panel,
    run: async (h) => {
      await h.page.cdp('Emulation.setPageScaleFactor', { pageScaleFactor: 4 });
    },
  },
  {
    // An edit or an unfurl changes the image slk holds back: the
    // question named the one it showed.
    name: 'the held image changes', start: { width: 1440, thread: true },
    applies: (o, kind) => kind === 'load-images',
    run: async (h) => {
      state.heldHost = 'beacon.example';
      h.s.push('channel');
    },
  },
  {
    name: 'a cover opens over the column', start: { width: 1440, thread: true },
    applies: (o) => !o?.file,
    run: async (h) => {
      await h.js("(() => { const head = document.createElement('div'); head.className = 'head-in'; head.textContent = 'Cover'; const body = document.createElement('div'); body.textContent = 'Something of the page\\'s own.'; slk.cover({ key: 'check-cover', head, body }); })()");
    },
  },
  {
    name: 'the image viewer opens over it', start: { width: 1440, thread: true },
    applies: (o) => !o.panel,
    run: async (h) => {
      await h.aim(`#m-${R.replace('.', '\\.')} img`);
      await h.until(() => h.js("slk.top()?.name === 'viewer'"));
    },
  },
];

// answerAll tries every way to answer: a click on each of the question's
// buttons as they were, Enter, Space and each answer's letter. It
// returns what was posted meanwhile.
export async function answerAll(h, table) {
  const n = h.posts();
  // The buttons clicked as the reader would (page.asReader): a click with
  // no act behind it posts nothing at all (slk.post).
  const ways = [() => h.page.asReader('(() => { for (const b of window.kept || []) b.click(); })()'), () => h.page.key('Enter'), () => h.page.key(' ')];
  for (const a of table?.answers || []) if (a.key) ways.push(() => h.page.key(a.key));
  h.fresh = [];
  for (const way of ways) {
    // A way that asks afresh (Enter on a card's button that has the
    // keyboard again presses it) opens a new question the user sees; the
    // next way would answer that one, not the lost one, so it is closed.
    const asked = await h.js('asked.length');
    await way();
    await sleep(120);
    if (await h.js(`asked.slice(${asked}).some(([, r]) => r)`)) {
      h.fresh.push(await h.js('slk.ask.current()?.kind'));
      await h.js('slk.ask.end(slk.ask.current()?.kind)');
      await h.blur();
    }
  }
  await sleep(200);
  return h.since(n);
}

// kindsOrFail is the registry's kinds that a check walks: each one needs
// an opener here, each opener's question must ask through slk.ask, and
// QUESTIONS_KINDS can narrow them.
export async function kindsOrFail(h) {
  const kinds = await h.kinds();
  const missing = kinds.filter((k) => !openers[k]);
  check('every question slk.ask knows has an opener in the questions checks', kinds.length > 0 && !missing.length, { kinds, missing });
  const unasked = Object.keys(openers).filter((k) => !kinds.includes(k));
  check('every question the checks open asks through slk.ask', !unasked.length, { kinds, unasked });
  const only = process.env.QUESTIONS_KINDS?.split(',');
  return kinds.filter((k) => openers[k] && (!only || only.includes(k)));
}
