// follows-latest: a reader at the end of a column follows what comes in,
// and one above its end stays where he reads and is told what came.
//
// At the end. Each row takes him to the end of the open thread one way
// (his wheel, G, j onto the last message, the thread just opened, his
// wheel up and back down, then the cursor put in the box), his pointer
// resting on the messages, then one thing changes: a reply, three
// replies, a reply slk counts as new (nobody was looking: the New line is
// drawn above it), the last reply edited longer eight times over (a bot
// that writes its message as it goes), a picture that loads late, a link
// preview, a reaction, his own lines in the box (and taken out again),
// the cursor in the box and out, full screen and back, the window narrower,
// the window shorter, the sidebar dragged wider, the Claude Code panel
// hidden and shown, replies that come while the page is behind another
// tab. Then the stream is at its end (scrollHeight - scrollTop -
// clientHeight under 1 px) and the last message's bottom is above the
// stream's bottom edge.
//
// Above the end. His wheel takes him 800 px up. Replies come, the last
// reply is edited longer, a reply of his own comes: the first message
// wholly in view keeps its top within 1 px, and the new-messages button
// (toend.js) shows with the count of the replies that are not his ("2
// new replies"; "2 new messages" over a conversation), its bottom edge
// 8 px above the column's box, centred on the box; 8 px above the
// typing line while that shows, and above the band a theme's picture
// stands in. Nothing new: no button. A press on it, G, and his own wheel
// down to the end each end at the end with the button gone, and the next
// reply is followed. On his way down the count drops as each new reply
// comes into view. G's cap shows only in the column the keyboard is in,
// and not while the cursor is in a box or the keyboard is in the sidebar
// or the Claude Code panel. The box grown by his lines takes the button
// up with it.
//
// His own message. From 800 px above the end he sends a reply, and a
// message from the conversation's box: the column goes to its end as slk
// takes the send, his message and the next one come in there with no
// button. An edit of a message of his saved from above the end moves
// nothing.
// FOLLOW_ONLY=<regex> runs the rows whose name matches. Run on lib.mjs's
// stub and headless Chrome; every name is invented.
//
//   node tools/pagetest/follows-latest.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import zlib from 'node:zlib';
import { stub, browser, check, done, sleep, esc, fixture, deadlineIn, windowAway } from './lib.mjs';

deadlineIn(900_000);

const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const fx = (n) => read('session', 'following', `${n}.html`);
const KEY = 'C12/1796835120.000100';
const OTHER = 'C12/1796830000.000100';
const LAST = '1796838720.000100';

const OWN = [17, 19, 21]; // the fillers that are his own, when the row asks
const filler = (i) => {
  const ts = `${1796836000 + i * 60}.000100`;
  const text = st.edited[ts] ?? `Note ${i} on the receipt layout: the footer prints the dock number and the bike's tag twice when the paper runs low.`;
  return `<article class="msg${st.ownFillers && OWN.includes(i) ? ' own' : ''}" id="m-${ts}"><time class="time" title="Today">9:${String(10 + (i % 40)).padStart(2, '0')}<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">${i % 2 ? 'Rowan Ashby' : 'Owen Pike'}</span></div><div class="body"><p>${esc(text)}</p></div></div></article>`;
};
const reply = (n, own = false) => `<article class="msg${own ? ' own' : ''}" id="m-${1796839000 + n * 60}.000100"><time class="time" title="Today">9:${58 + n > 59 ? '59' : 58 + n}<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Mei-Lin Castell</span></div><div class="body"><p>Kiosk ${n + 2} printed it right this time, and the footer shows the dock number once.</p></div></div></article>`;
const WORDS = 'Found it: the driver sends the footer twice when the paper sensor flickers. A fix that waits for the sensor to settle is two lines, as asked. I will test it on kiosk 2 and kiosk 4 before lunch and post what I see. '.split(' ');

const chanMsg = (n, text) => `<article class="msg" id="c-${1764936000 + n * 60}.000100"><time class="time" title="Today">12:${String(10 + (n % 40)).padStart(2, '0')}<span class="ampm">PM</span></time><div class="main"><div class="who"><span class="name">${n % 2 ? 'Ines Okafor' : 'Owen Pike'}</span></div><div class="body"><p>${text}</p></div></div></article>`;

const fresh = () => ({
  other: false, // another thread is open
  replies: 0, // replies after the last
  unread: 0, // how many of the replies slk counts as new: the thread's top line says so, and the New line is above the first
  ownReply: false, // one more reply after those, his own
  chanNew: 0, // messages in the conversation after its last
  live: '', // the thread's typing line
  lastWords: 0, // the last reply's text is this many words of WORDS, 0 as the fixture has it
  react: false,
  preview: false,
  image: 0,
  session: true, // a session follows the thread (the Claude Code panel)
  ownFillers: false, // three of the messages above the end are his own
  edited: {}, // a message of his -> the text his edit gave it
  edit: ['', '', ''], // the edit part: [id, message, text]
  outcomes: [], // [id, state]: where each action the page sent stands
});
let st = fresh();
const threadHTML = () => {
  let h = quiet('thread');
  const at = h.indexOf('<article class="msg" id="m-1796838480.000100"');
  h = h.slice(0, at) + Array.from({ length: 30 }, (_, i) => filler(i)).join('') + h.slice(at);
  const lastAt = h.indexOf(`<article class="msg" id="m-${LAST}"`);
  const was = h.slice(lastAt, h.indexOf('</article>', lastAt) + 10);
  let last = was;
  if (st.lastWords) last = last.replace(/<div class="body">.*<\/div><\/div><\/article>$/s, `<div class="body"><p>${Array.from({ length: st.lastWords }, (_, i) => WORDS[i % WORDS.length]).join(' ')}</p></div></div></article>`);
  if (st.image) last = last.replace('</div></div></article>', `<p><img src="img/late-${st.image}" alt="kiosk-2-receipt.png"></p></div></div></article>`);
  if (st.preview) last = last.replace('</div></div></article>', '<div class="att"><p><strong>Harbor Loop: receipt printers</strong></p><p>How the dockside kiosks print a receipt, and what the paper sensor reports while the roll runs low.</p></div></div></div></article>');
  if (st.react) last = last.replace('</div></div></article>', '<div class="reacts"><button type="button" class="react" data-emoji="eyes" title=":eyes:" aria-pressed="false"><span class="emoji">👀</span>1</button></div></div></div></article>');
  h = h.replace(was, last).replace(/<\/div>$/, Array.from({ length: st.replies }, (_, i) => reply(i)).join('') + (st.ownReply ? reply(st.replies, true) : '') + '</div>');
  return st.other ? h.replaceAll(KEY, OTHER).replace(/id="m-1796835120\.000100"/, 'id="m-1796830000.000100"') : h;
};
// The conversation: the fixture's, with 30 messages before its last and
// chanNew after it.
const channelHTML = () => {
  const h = read('merged', 'thread', 'channel.html');
  const at = h.indexOf('<div class="newline" id="c-new">');
  const more = Array.from({ length: st.chanNew }, (_, i) => chanMsg(200 + i, `Tile set ${i + 2} is in as well.`)).join('');
  return h.slice(0, at) + Array.from({ length: 30 }, (_, i) => chanMsg(i, `Label pass ${i}: the pier names overlap the ferry line at the two smallest sizes.`)).join('') + h.slice(at).replace(/<\/div>$/, more + '</div>');
};
// The thread's top line as slk words it when replies came that nobody
// was looking at (internal/pinned, SentenceOf).
const NEW = read('threadstate', 'new-1', 'thread-state.html').match(/<p class="ts-sentence".*?<\/p>/s)[0];
const threadState = () => (!st.unread ? fx('thread-state') : fx('thread-state')
  .replace(/data-new="[^"]*"/, `data-new="${1796839000 + (st.replies - st.unread) * 60}.000100"`)
  .replace(/<p class="ts-sentence".*?<\/p>/s, NEW.replace('1 new.', `${st.unread} new.`).replace('One reply', st.unread === 1 ? 'One reply' : `${st.unread} replies`)));
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel-box'].map((n) => [n, () => read('merged', 'thread', `${n}.html`)])),
  channel: channelHTML,
  live: () => `<div class="live"><p data-place="T1 ${KEY}">${esc(st.live)}</p></div>`,
  head: () => quiet('head'),
  thread: threadHTML,
  box: () => quiet('box'),
  pinned: () => fx('pinned'),
  'thread-state': threadState,
  session: () => (st.session ? fx('session') : ''),
  edit: () => `<div data-id="${esc(st.edit[0])}" data-message="${esc(st.edit[1])}">${esc(st.edit[2])}</div>`,
  outcomes: () => '<div>' + st.outcomes.map(([id, state]) => `<i data-id="${esc(id)}" data-state="${state}"></i>`).join('') + '</div>',
};
// A picture whose bytes come when the row says: 48 x 120 px, grey.
let pictureWaits = [];
const PICTURE = (() => {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(48, 0);
  ihdr.writeUInt32BE(120, 4);
  ihdr[8] = 8;
  const rows = Buffer.alloc(120 * 49, 0x80);
  for (let y = 0; y < 120; y++) rows[y * 49] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
})();
// A theme with a picture on the reply box's top edge, in T3 Code's
// shape: an amber square, 40 px, standing on the box.
const THEMES = {
  names: ['--ground'],
  skipped: [],
  themes: [{
    id: 'harbor-night', name: 'Harbor night', appearance: 'dark', vars: { '--ground': '#10141c' },
    css: "[data-chat-composer-form]{position:relative}\n[data-chat-composer-form]::after{content:'';position:absolute;bottom:100%;left:300px;width:40px;height:40px;pointer-events:none;background:#f59e0b}",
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
    if (req.method === 'GET' && n === 'themes') {
      res.setHeader('Content-Type', 'application/json');
      // slk's answer as the stub gives it (the built-in themes, lib.mjs),
      // with this check's theme file in it.
      res.end(JSON.stringify({ ...s.themes, ...THEMES }));
      return true;
    }
    if (req.method !== 'GET' || !n.startsWith('img/late')) return false;
    pictureWaits.push(() => {
      res.setHeader('Content-Type', 'image/png');
      res.end(PICTURE);
    });
    return true;
  },
});

const page = await browser({ width: 1440, height: 900 });
const { js } = page;
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};

// measure: the thread's stream, its distance from its end, and the last
// message's bottom against the stream's bottom edge (over 0: cut off).
const measure = () => js(`(() => {
  const s = document.getElementById('stream');
  const r = s.getBoundingClientRect();
  const msgs = [...s.querySelectorAll('article.msg')].filter((m) => m.getClientRects().length);
  const round = (v) => Math.round(v * 10) / 10;
  return { gap: round(s.scrollHeight - s.scrollTop - s.clientHeight), cut: msgs.length ? round(msgs.at(-1).getBoundingClientRect().bottom - r.bottom) : 0, last: msgs.at(-1)?.id || '', shown: s.clientHeight > 0, height: s.clientHeight, newLine: !!s.querySelector('.ts-new') };
})()`);
const streamPoint = (id) => js(`(() => { const r = document.getElementById('${id}').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 3)]; })()`);
// still waits until the stream's scroll and size are the same over n
// frames, its scroll having moved from from (a number) or not, at most
// 1.5 s: a wheel's scroll has ended.
const still = (from = null, n = 2, id = 'stream') => js(`new Promise((ok) => {
  const s = document.getElementById('${id}');
  const at = () => s.scrollTop + ' ' + s.scrollHeight + ' ' + s.clientHeight;
  const end = performance.now() + 1500;
  let last = at();
  let same = 0;
  const step = () => {
    const now = at();
    same = now === last ? same + 1 : 0;
    last = now;
    const moved = ${from === null} || Math.abs(s.scrollTop - ${from ?? 0}) >= 1 || s.scrollHeight - s.scrollTop - s.clientHeight < 1 || s.scrollTop === 0;
    if ((same >= ${n} && moved) || performance.now() > end) ok(0);
    else requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
})`);
const wheel = async (dy, id = 'stream') => {
  const [x, y] = await streamPoint(id);
  const from = await js(`document.getElementById('${id}').scrollTop`);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', pointerType: 'mouse' });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: dy, pointerType: 'mouse' });
  await still(from, 2, id);
};
const gapOf = (id) => js(`(() => { const s = document.getElementById('${id}'); return s.scrollHeight - s.scrollTop - s.clientHeight; })()`);
const wheelToEnd = async (id = 'stream') => {
  await wheel(3000, id);
  for (let i = 0; i < 5 && (await gapOf(id)) >= 1; i++) await wheel(3000, id);
};
const inThread = () => page.asReader('(slk.session.leave(), slk.pinnedList.leave(), slk.list.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)');

// mode puts the page in a view of the t3 look at a size, the thread
// showing and the keyboard in it.
const mode = async (m, w, h) => {
  if ((await js('innerWidth')) !== w || (await js('innerHeight')) !== h) await page.size(w, h);
  await page.asReader(`slk.pinned.view(${JSON.stringify(m)})`);
  await inThread();
  await still();
};

// load starts each row from slk's state as fresh() has it, with from set.
let loaded = false;
let pictures = 0;
const shown = (key, n) => js(`(document.querySelector('#thread > .msgs')?.dataset.thread ?? '') === ${JSON.stringify(key)} && document.querySelectorAll('#thread article.msg').length === ${n}`);
const count = () => (threadHTML().match(/<article /g) || []).length;
const load = async (from = {}) => {
  st = { ...fresh(), ...from };
  if (st.image) st.image = ++pictures;
  pictureWaits = [];
  s.push(...Object.keys(parts));
  if (!loaded) await page.open(s.url);
  loaded = true;
  await until(() => shown(KEY, count()));
  await page.endHold();
  await still();
};

// How he got to the end.
const reaches = {
  'his wheel': wheelToEnd,
  G: async () => {
    await wheel(-800);
    await page.key('G');
    await still();
  },
  'j onto the last message': async () => {
    await wheel(-800);
    await page.key('G');
    await page.key('k');
    await page.key('k');
    await page.key('j');
    await page.key('j');
    await still();
  },
  'the thread just opened': async () => {
    st.other = true;
    s.push('thread', 'head', 'box', 'thread-state', 'session');
    await until(() => shown(OTHER, count()));
    st.other = false;
    s.push('thread', 'head', 'box', 'thread-state', 'session');
    await until(() => shown(KEY, count()));
    await page.endHold();
    await inThread();
    await still(null, 6);
  },
  'another thread opened while he was 800 px above the end of this one': async () => {
    await wheelToEnd();
    await wheel(-800);
    st.other = true;
    s.push('thread', 'head', 'box', 'thread-state', 'session');
    await until(() => shown(OTHER, count()));
    await page.endHold();
    await inThread();
    await still(null, 6);
  },
  'his wheel up and back down': async () => {
    await wheelToEnd();
    await wheel(-800);
    await wheelToEnd();
  },
  'his wheel, then the cursor in the box': async () => {
    await wheelToEnd();
    await page.key('i');
    await still(null, 4);
  },
};

// What changes: each is slk's (a commit), the window's, or his own act
// away from the messages.
const push = (...names) => s.push(...names);
const causes = {
  'a reply': () => ((st.replies = 1), push('thread')),
  'three replies, 40 ms apart': async () => {
    for (let i = 1; i <= 3; i++) {
      st.replies = i;
      push('thread');
      await sleep(40);
    }
  },
  'a reply slk counts as new, the New line drawn above it': () => ((st.replies = 1), (st.unread = 1), push('thread', 'thread-state')),
  'the last reply edited longer eight times, 50 ms apart': async () => {
    for (let i = 1; i <= 8; i++) {
      st.lastWords = i * 24;
      push('thread');
      await sleep(50);
    }
  },
  'a picture in the last reply loads late': () => pictureWaits.splice(0).forEach((f) => f()),
  'a link preview under the last reply': () => ((st.preview = true), push('thread')),
  'a reaction on the last reply': () => ((st.react = true), push('thread')),
  'four more lines of his in the box': async () => {
    await page.key('i');
    for (let i = 0; i < 4; i++) {
      await page.type(`line ${i}`);
      await page.key('Enter', { shift: true });
    }
  },
  'three lines of his in the box, then taken out again': async () => {
    await page.key('i');
    for (let i = 0; i < 3; i++) {
      await page.type(`line ${i}`);
      await page.key('Enter', { shift: true });
    }
    await still(null, 4);
    await js("(document.getElementById('box').select(), 0)");
    await page.key('Backspace');
  },
  'the cursor put in the box and taken out (i, Esc)': async () => {
    await page.key('i');
    await still(null, 4);
    await page.key('Escape');
  },
  'the thread made full screen and back (t, t)': async () => {
    await page.key('t');
    await still(null, 4);
    await page.key('t');
  },
  'the window 140 px narrower': async () => page.size((await js('innerWidth')) - 140, await js('innerHeight')),
  'the window 240 px shorter': async () => page.size(await js('innerWidth'), (await js('innerHeight')) - 240),
  'the sidebar dragged 120 px wider': async () => {
    const [x, y] = await js(`(() => { const r = document.querySelector('.rz-pinned').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()`);
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    for (let i = 1; i <= 6; i++) {
      await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + i * 20, y, button: 'left', buttons: 1 });
      await sleep(20);
    }
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x + 120, y, button: 'left', clickCount: 1 });
  },
  'the Claude Code panel hidden (s)': async () => page.key('s'),
  'the Claude Code panel hidden and shown again (s, s)': async () => {
    await page.key('s');
    await still(null, 4);
    await page.key('s');
  },
  'a reply, then the Claude Code panel hidden (s)': async () => {
    st.replies = 1;
    push('thread');
    await still(null, 4);
    await page.key('s');
  },
  'two replies while the page is behind another tab': async () => {
    await windowAway(page, js, async () => {
      st.replies = 1;
      push('thread');
      await sleep(150);
      st.replies = 2;
      push('thread');
      await sleep(150);
    });
  },
};
const ALL = Object.keys(causes);
const SOME = ['a reply', 'the last reply edited longer eight times, 50 ms apart', 'the window 240 px shorter'];

// The rows: every cause after his wheel, in the thread view with the
// Claude Code panel beside the thread (1440) and under it (960), and in
// the Slack view; the other ways to the end with three of the causes.
const rows = [];
for (const [m, w, h] of [['thread', 1440, 900], ['slack', 1440, 900], ['thread', 960, 900]]) {
  for (const c of ALL) {
    if (m === 'slack' && c.includes('Claude Code')) continue;
    rows.push({ m, w, h, reach: 'his wheel', cause: c });
  }
}
for (const reach of Object.keys(reaches).slice(1)) for (const c of SOME) rows.push({ m: 'thread', w: 1440, h: 900, reach, cause: c });
for (const c of SOME) rows.push({ m: 'thread', w: 760, h: 900, reach: 'another thread opened while he was 800 px above the end of this one', cause: c });

for (const r of rows) {
  const name = `${r.w}x${r.h} ${r.m} view, at the end by ${r.reach}: ${r.cause}`;
  if (process.env.FOLLOW_ONLY && !new RegExp(process.env.FOLLOW_ONLY).test(name)) continue;
  await load(r.cause.includes('picture') ? { image: 1 } : {});
  await mode(r.m, r.w, r.h);
  await reaches[r.reach]();
  const before = await measure();
  await causes[r.cause]();
  await sleep(150);
  await still(null, 6);
  const after = await measure();
  const ok = !before.shown || (before.gap < 1 && after.gap < 1 && after.cut <= 0.5 && (after.newLine || !r.cause.includes('New line')));
  console.log(`${ok ? 'ok  ' : 'LEFT'} ${name}: gap ${before.gap} -> ${after.gap}, the last message's bottom past the stream's ${before.cut} -> ${after.cut}, stream ${before.height} -> ${after.height} px${before.shown ? '' : ' (thread not shown)'}`);
  check(`${name}: he stays at the end`, ok, { before, after });
  if (await page.banner()) await page.endHold();
}

// ---------- Above the end: his place, and the new-messages button ----------

// button is a column's new-messages button as it shows: its words,
// whether G's cap shows, how far its bottom edge is above the column's
// box (toBox), above the band a theme's picture stands in over the box
// (toBand: the box's top margin) and above the typing line (toLive, null
// with none), its middle from the box's (off), whether it is within the
// box's sides, its top, and its middle to press; and how the stream fades
// out under it: whether the stream has a mask (fade), how far up from its
// foot the mask leaves nothing of it (clear), how far above that it is
// whole again (whole), and how far the button's top edge stands over its
// foot (over). null where the page draws none.
const button = (id) => js(`(() => {
  const body = document.getElementById('${id}').parentElement;
  const b = body.querySelector('.dock .to-end > button');
  if (!b) return null;
  const shown = b.getClientRects().length > 0;
  const r = b.getBoundingClientRect();
  const box = body.querySelector('.dock .box');
  const br = box.getBoundingClientRect();
  const live = [...body.querySelectorAll('.live-line')].find((l) => l.getClientRects().length);
  const round = (v) => Math.round(v * 10) / 10;
  const stream = body.querySelector('.stream'), mask = getComputedStyle(stream).maskImage;
  const stops = [...mask.matchAll(/calc\\(100% - ([\\d.]+)px\\)/g)].map((m) => Number(m[1]));
  return {
    fade: mask !== 'none', clear: /rgba\\(0, 0, 0, 0\\) calc\\(100% - [\\d.]+px\\)\\)$/.test(mask) ? stops.at(-1) : 0, whole: stops[0] ?? 0, over: round(stream.getBoundingClientRect().bottom - r.top),
    shown, words: shown ? b.querySelector('span').textContent : '', cap: shown && b.querySelector('kbd').getClientRects().length > 0,
    toBox: round(br.top - r.bottom), toBand: round(br.top - parseFloat(getComputedStyle(box).marginTop) - r.bottom), toLive: live ? round(live.getBoundingClientRect().top - r.bottom) : null,
    off: round((r.left + r.right) / 2 - (br.left + br.right) / 2), within: r.left >= br.left && r.right <= br.right,
    top: round(r.top), point: [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)],
  };
})()`);
// ring is the outline of the button the cursor is on, and whether its
// colour is the look's token named: 2 px, solid.
const ring = (id, token) => js(`(() => {
  const b = document.getElementById('${id}').parentElement.querySelector('.dock .to-end > button');
  const c = getComputedStyle(b);
  const hex = getComputedStyle(document.documentElement).getPropertyValue('${token}').trim();
  const rgb = hex.length === 7 ? 'rgb(' + [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ') + ')' : hex;
  return { on: document.activeElement === b, colour: c.outlineColor, style: c.outlineStyle, width: c.outlineWidth, token: rgb, same: c.outlineColor === rgb && c.outlineStyle === 'solid' && c.outlineWidth === '2px' };
})()`);
// placed: the button shows, its bottom edge 8 px above what is under it
// (the box, or the typing line when that shows), centred on the box and
// within its sides.
const placed = (b) => !!b && b.shown && Math.abs((b.toLive ?? b.toBox) - 8) <= 0.5 && Math.abs(b.off) <= 1 && b.within;
// faded: while the button shows, the stream fades out to the column's
// ground above it, so no message shows beside or behind the button:
// nothing of the stream from 2 to 4 px over the button's top edge down,
// and a fade over the 16 px above that.
const faded = (b) => !!b && b.shown && b.fade && b.clear - b.over >= 2 && b.clear - b.over <= 4 && b.whole - b.clear === 16;
// reads is the first message wholly in view in a stream, and its top
// against the stream's.
const reads = (id) => js(`(() => {
  const s = document.getElementById('${id}');
  const r = s.getBoundingClientRect();
  const m = [...s.querySelectorAll('article.msg')].find((m) => { const b = m.getBoundingClientRect(); return b.top >= r.top && b.bottom <= r.bottom; });
  return m ? { id: m.id, top: Math.round((m.getBoundingClientRect().top - r.top) * 10) / 10 } : null;
})()`);
const topOf = (id, msg) => js(`(() => { const m = document.getElementById(${JSON.stringify(msg)}); return m ? Math.round((m.getBoundingClientRect().top - document.getElementById('${id}').getBoundingClientRect().top) * 10) / 10 : null; })()`);
const settle = async (id = 'stream') => {
  await sleep(150);
  await still(null, 6, id);
};
const selected = () => js(`document.querySelector('#thread article.msg.sel')?.id || ''`);
const lastOf = (id) => js(`[...document.querySelectorAll('#${id} article.msg')].at(-1)?.id || ''`);

for (const [m, w, h] of [['thread', 1440, 900], ['slack', 1440, 900], ['thread', 760, 900]]) {
  const at = `${w}x${h} ${m} view, 800 px above the end`;
  if (process.env.FOLLOW_ONLY && !new RegExp(process.env.FOLLOW_ONLY).test(at)) continue;
  await load();
  await mode(m, w, h);
  await wheelToEnd();
  await wheel(-800);
  const read0 = await reads('stream');
  let b = await button('stream');
  check(`${at}, nothing new: no button, and the stream does not fade out above the box's own fade`, !!b && !b.shown && !b.fade, b);

  st.replies = 1;
  push('thread');
  await settle();
  b = await button('stream');
  let top = await topOf('stream', read0.id);
  console.log(`${at}: a reply: the message he reads ${read0.top} -> ${top} px from the stream's top, the button ${JSON.stringify(b)}`);
  await page.shot(`follows-latest-${w}-${m}-one-new.png`);
  check(`${at}: a reply moves nothing he reads`, top !== null && Math.abs(top - read0.top) < 1, { read0, top });
  check(`${at}: a reply: the button says "1 new reply" with G's cap, its bottom edge 8 px above the reply box, centred on the box`, placed(b) && b.words === '1 new reply' && b.cap, b);
  check(`${at}: a reply: the stream fades out above the button, so no message shows beside or behind it`, faded(b), b);

  st.replies = 3;
  push('thread');
  await settle();
  b = await button('stream');
  top = await topOf('stream', read0.id);
  check(`${at}: two more replies: "3 new replies", and nothing he reads moved`, !!b && b.words === '3 new replies' && top !== null && Math.abs(top - read0.top) < 1, { b, read0, top });

  st.lastWords = 60;
  st.ownReply = true;
  st.live = 'Claude is thinking...';
  push('thread', 'live');
  await settle();
  b = await button('stream');
  top = await topOf('stream', read0.id);
  check(`${at}: a reply edited longer and a reply of his own: still "3 new replies", nothing he reads moved, and the button's bottom edge is 8 px above the typing line`, placed(b) && b.words === '3 new replies' && b.toLive !== null && top !== null && Math.abs(top - read0.top) < 1, { b, read0, top });
  check(`${at}: with the typing line the button stands higher, and the stream fades out above it there`, faded(b), b);

  await page.shot(`follows-latest-${w}-${m}-three-new.png`);
  // A press on the button: G in that column.
  if (b?.shown) await page.mouse(...b.point, true);
  await settle();
  b = await button('stream');
  let gap = await gapOf('stream');
  check(`${at}: a press on the button: the stream is at its end, its newest message selected, the button gone and the fade with it`, gap < 1 && !!b && !b.shown && !b.fade && (await selected()) === (await lastOf('thread')), { gap, b, selected: await selected() });
  st.replies = 4;
  st.ownReply = false;
  push('thread');
  await settle();
  b = await button('stream');
  gap = await gapOf('stream');
  check(`${at}: the next reply after the press is followed, with no button`, gap < 1 && !!b && !b.shown, { gap, b });

  // G.
  await wheel(-800);
  st.replies = 5;
  push('thread');
  await settle();
  b = await button('stream');
  const shownForG = !!b && b.shown && b.words === '1 new reply';
  await inThread();
  await page.key('G');
  await settle();
  b = await button('stream');
  gap = await gapOf('stream');
  check(`${at}: up again, a reply shows the button; G: the stream is at its end and the button gone`, shownForG && gap < 1 && !b.shown, { shownForG, gap, b });

  // His own wheel to the end.
  await wheel(-800);
  st.replies = 6;
  push('thread');
  await settle();
  b = await button('stream');
  const shownForWheel = !!b && b.shown;
  await wheelToEnd();
  await settle();
  b = await button('stream');
  check(`${at}: up again, a reply shows the button; his wheel down to the end: the button gone`, shownForWheel && !!b && !b.shown, { shownForWheel, b });
  st.replies = 7;
  push('thread');
  await settle();
  b = await button('stream');
  gap = await gapOf('stream');
  check(`${at}: the next reply after his wheel reached the end is followed, with no button`, gap < 1 && !!b && !b.shown, { gap, b });

  // Another thread opens at its end, with no button.
  await wheel(-800);
  st.replies = 8;
  push('thread');
  await settle();
  const shownForOpen = !!(await button('stream'))?.shown;
  st.other = true;
  push('thread', 'head', 'box', 'thread-state', 'session');
  await until(() => shown(OTHER, count()));
  await page.endHold();
  await settle();
  b = await button('stream');
  gap = await gapOf('stream');
  check(`${at}: up again with the button showing, another thread opens: at its end, with no button`, shownForOpen && gap < 1 && !!b && !b.shown, { shownForOpen, gap, b });
  st.other = false;

  // The newest message selected, then 100 px of his wheel up: it is
  // still in view, and a reply moves nothing.
  await load();
  await mode(m, w, h);
  await page.key('G');
  await settle();
  await wheel(-100);
  const near = { gap: await gapOf('stream'), read: await reads('stream') };
  st.replies = 1;
  push('thread');
  await settle();
  b = await button('stream');
  top = near.read && (await topOf('stream', near.read.id));
  console.log(`${w}x${h} ${m} view, the newest message selected and ${near.gap} px above the end: a reply: the message he reads ${near.read?.top} -> ${top}, gap -> ${await gapOf('stream')}, the button ${JSON.stringify(b)}`);
  check(`${w}x${h} ${m} view, the newest message selected, 100 px of his wheel above the end: a reply moves nothing he reads, and the button says "1 new reply"`, near.gap >= 1 && top !== null && Math.abs(top - near.read.top) < 1 && !!b && b.shown && b.words === '1 new reply', { near, top, b });

  if (m !== 'slack') continue;
  // The conversation's column: its own button, counted apart from the
  // thread's, and G's cap only where the keyboard is.
  await load();
  await mode(m, w, h);
  const both = await js(`document.getElementById('chan-stream').clientHeight > 0 && document.getElementById('stream').clientHeight > 0`);
  await wheelToEnd('chan-stream');
  await wheel(-800, 'chan-stream');
  await wheel(-800);
  const chanRead = await reads('chan-stream');
  st.chanNew = 2;
  st.replies = 1;
  push('channel', 'thread');
  await settle('chan-stream');
  const cb = await button('chan-stream');
  const tb = await button('stream');
  const chanTop = chanRead && (await topOf('chan-stream', chanRead.id));
  console.log(`${at}: the conversation's column: the message he reads ${chanRead?.top} -> ${chanTop}, its button ${JSON.stringify(cb)}, the thread's ${JSON.stringify(tb)}`);
  await page.shot(`follows-latest-${w}-${m}-both-columns.png`);
  check(`${at}: both columns show; two messages in the conversation and a reply in the thread: "2 new messages" over the conversation's box, "1 new reply" over the reply box, each 8 px above its own box and centred on it, nothing he reads moved`,
    both && placed(cb) && cb.words === '2 new messages' && placed(tb) && tb.words === '1 new reply' && chanTop !== null && Math.abs(chanTop - chanRead.top) < 1, { both, cb, tb, chanRead, chanTop });
  check(`${at}: G's cap shows on the button of the column the keyboard is in (the thread's), not on the other`, !!cb && !!tb && tb.cap && !cb.cap, { cb, tb });
  if (cb?.shown) await page.mouse(...cb.point, true);
  await settle('chan-stream');
  const cb2 = await button('chan-stream');
  const tb2 = await button('stream');
  const chanGap = await gapOf('chan-stream');
  check(`${at}: a press on the conversation's button: the conversation at its end and its button gone, the keyboard there; the thread's button stays, now without the cap`, chanGap < 1 && !!cb2 && !cb2.shown && !!tb2 && tb2.shown && !tb2.cap && (await js("slk.col.id")) === 'channel', { chanGap, cb2, tb2 });
}
// ---------- The button's cap, its place, and the count on his way down ----------
{
  const at = 'the button, 1440x900 thread view, 800 px above the end';
  if (!process.env.FOLLOW_ONLY || new RegExp(process.env.FOLLOW_ONLY).test(at)) {
    await load();
    await mode('thread', 1440, 900);
    await wheelToEnd();
    await wheel(-800);
    st.replies = 3;
    push('thread');
    await settle();
    const start = await button('stream');

    // G's cap shows while G would go to this column's newest message.
    const cap = async (where) => {
      await settle();
      return { cap: (await button('stream'))?.cap, there: await js(where) };
    };
    const caps = { thread: await cap("slk.col === thread && document.activeElement === document.body") };
    await page.key('i');
    caps.box = await cap("document.activeElement === document.getElementById('box')");
    await page.key('Escape');
    caps.out = await cap("slk.col === thread && document.activeElement !== document.getElementById('box')");
    await page.key('h');
    caps.sidebar = await cap('!!(slk.pinnedList?.active() || slk.list?.active())');
    await page.key('l');
    caps.back = await cap('slk.col === thread && !slk.pinnedList?.active() && !slk.list?.active()');
    await page.key('l');
    caps.panel = await cap('!!slk.session?.active()');
    await inThread();
    check(`${at}, three replies: G's cap shows with the keyboard in the thread; not with the cursor in the reply box (i), again after Esc; not with the keyboard in the sidebar (h), again back in the thread (l); not with it in the Claude Code panel (l)`,
      Object.values(caps).every((c) => c.there) && caps.thread.cap && !caps.box.cap && caps.out.cap && !caps.sidebar.cap && caps.back.cap && !caps.panel.cap, caps);

    // The reply box grown by his lines: the button goes up with it, and
    // the messages at the stream's bottom edge stay, as in Slack.
    const startGap = await gapOf('stream');
    await page.key('i');
    for (let i = 0; i < 3; i++) {
      await page.type(`line ${i}`);
      await page.key('Enter', { shift: true });
    }
    await settle();
    const grown = await button('stream');
    const grownGap = await gapOf('stream');
    console.log(`${at}: three more lines of his in the reply box: the button's top ${start?.top} -> ${grown?.top}, ${grown?.toBox} px above the box, the thread ${startGap} -> ${grownGap} px above its end`);
    check(`${at}: three more lines of his in the reply box: the button is 8 px above the taller box, 40 px or more higher than it was, without G's cap, and the thread is as far above its end as it was`,
      placed(start) && placed(grown) && grown.top <= start.top - 40 && !grown.cap && startGap > 700 && Math.abs(grownGap - startGap) < 1, { start, grown, startGap, grownGap });
    await js("(document.getElementById('box').select(), 0)");
    await page.key('Backspace');
    await page.key('Escape');
    await settle();

    // His wheel down: each new reply that comes into view leaves the count.
    // below is how far each new reply's bottom is under the stream's.
    const below = () => js(`(() => { const s = document.getElementById('stream'); const foot = s.getBoundingClientRect().bottom; return [...s.querySelectorAll('article.msg')].slice(-3).map((m) => Math.round((m.getBoundingClientRect().bottom - foot) * 10) / 10); })()`);
    const steps = [{ below: await below(), b: await button('stream') }];
    for (const i of [0, 1]) {
      await wheel(steps.at(-1).below[i] + 2);
      await settle();
      steps.push({ below: await below(), b: await button('stream'), gap: await gapOf('stream') });
    }
    console.log(`${at}: his wheel down, a reply at a time: ${steps.map((x) => `${JSON.stringify(x.below)} "${x.b?.words}"`).join(' -> ')}`);
    const inView = (x) => x.below.filter((d) => d <= 0).length;
    check(`${at}: his wheel brings the first new reply into view: "2 new replies"; the second: "1 new reply"; still above the end`,
      inView(steps[0]) === 0 && steps[0].b?.words === '3 new replies' && inView(steps[1]) === 1 && steps[1].b?.words === '2 new replies' && inView(steps[2]) === 2 && steps[2].b?.words === '1 new reply' && steps[2].b.shown && steps[2].gap >= 1, steps);
    await wheelToEnd();
    await settle();
    const end = { gap: await gapOf('stream'), b: await button('stream') };
    st.replies = 4;
    push('thread');
    await settle();
    const next = { gap: await gapOf('stream'), b: await button('stream') };
    check(`${at}: his wheel on down to the end: the button gone, and the next reply is followed with no button`, end.gap < 1 && !!end.b && !end.b.shown && next.gap < 1 && !!next.b && !next.b.shown, { end, next });
    if (await page.banner()) await page.endHold();
  }
}
// A reader a little above the end, nearer to it than the reply box is
// tall: each key he types measures the box at one line (slk.fitToText),
// for which the stream is taller and the browser pulls his scroll into
// the shorter range. That pull is no scroll of his: nothing he reads
// moves.
{
  const at = 'a reader 30 px above the end, 1440x900 thread view, the reply box four lines tall';
  if (!process.env.FOLLOW_ONLY || new RegExp(process.env.FOLLOW_ONLY).test(at)) {
    await load();
    await mode('thread', 1440, 900);
    await wheelToEnd();
    await page.key('i');
    for (let i = 0; i < 3; i++) {
      await page.type(`line ${i}`);
      await page.key('Enter', { shift: true });
    }
    await settle();
    const tall = await js("document.getElementById('box').offsetHeight");
    const atEnd = await gapOf('stream');
    await wheel(-30);
    await settle();
    const was = { gap: await gapOf('stream'), read: await reads('stream') };
    await page.type('x');
    await settle();
    const now = { gap: await gapOf('stream'), top: was.read && (await topOf('stream', was.read.id)) };
    console.log(`${at} (${tall} px): at the end ${atEnd}, then his wheel up: ${was.gap} px above the end; a key in the box: the message he reads ${was.read?.top} -> ${now.top}, ${was.gap} -> ${now.gap} px above the end`);
    check(`${at}: a key typed in the box moves nothing he reads, and he is as far above the end as he was`,
      atEnd < 1 && tall > 80 && was.gap >= 5 && was.gap < tall - 30 && now.top !== null && Math.abs(now.top - was.read.top) < 1 && Math.abs(now.gap - was.gap) < 1, { tall, atEnd, was, now });
    await js("(document.getElementById('box').select(), 0)");
    await page.key('Backspace');
    await page.key('Escape');
    await settle();
    if (await page.banner()) await page.endHold();
  }
}
// By the keyboard alone: from the reply box (i) Shift+Tab puts the cursor
// on the button, the control before the box, and Enter presses it. The
// button goes with the cursor on it, and his keys go on to the thread:
// what comes next holds none of them.
{
  const at = 'the button, 1440x900 thread view, 800 px above the end, by the keyboard alone';
  if (!process.env.FOLLOW_ONLY || new RegExp(process.env.FOLLOW_ONLY).test(at)) {
    await load();
    await mode('thread', 1440, 900);
    await wheelToEnd();
    await wheel(-800);
    st.replies = 2;
    push('thread');
    await settle();
    await page.key('i');
    await page.key('Tab', { shift: true });
    const on = await js("!!document.activeElement?.closest('.to-end')");
    const blue = await ring('stream', '--blue');
    check(`${at}: with the cursor on it the button has the t3 look's ring for a button: 2 px of its blue`, blue.on && blue.same, blue);
    await page.key('Enter');
    await settle();
    const pressed = { gap: await gapOf('stream'), b: await button('stream'), selected: (await selected()) === (await lastOf('thread')), banner: await page.banner() };
    st.replies = 3;
    push('thread');
    await settle();
    const next = { gap: await gapOf('stream'), b: await button('stream'), banner: await page.banner(), cursor: await js("document.activeElement?.tagName") };
    console.log(`${at}: i, Shift+Tab: the cursor on the button ${on}; Enter: gap ${pressed.gap}, banner ${JSON.stringify(pressed.banner?.text ?? null)}; the next reply: gap ${next.gap}, banner ${JSON.stringify(next.banner?.text ?? null)}`);
    check(`${at}: i, Shift+Tab onto the button, Enter: the thread is at its end, its newest reply selected, the button gone; the next reply is followed, and his keys are not held`,
      on && pressed.gap < 1 && !!pressed.b && !pressed.b.shown && pressed.selected && !pressed.banner && next.gap < 1 && !!next.b && !next.b.shown && !next.banner, { on, pressed, next });
    if (await page.banner()) await page.endHold();
  }
}
// The slk look (Ctrl+E), where the box stands right of the times' column,
// and a theme whose picture stands on the reply box.
for (const w of [1440, 760]) {
  const at = `the button, ${w}x900 thread view in the slk look, 800 px above the end`;
  if (process.env.FOLLOW_ONLY && !new RegExp(process.env.FOLLOW_ONLY).test(at)) continue;
  await load();
  await mode('thread', w, 900);
  await page.key('e', { ctrl: true });
  const slkLook = await until(() => js("document.documentElement.dataset.look === 'slk'"));
  await inThread();
  await wheelToEnd();
  await wheel(-800);
  st.replies = 2;
  push('thread');
  await settle();
  const b = await button('stream');
  st.live = 'Claude is thinking...';
  push('live');
  await settle();
  const live = await button('stream');
  console.log(`${at}: two replies: the button ${JSON.stringify(b)}, with the typing line ${JSON.stringify(live)}`);
  check(`${at}: two replies: "2 new replies", 8 px above the reply box and centred on it; with the typing line, 8 px above that; the stream fades out above it at each`, slkLook && placed(b) && b.toLive === null && b.words === '2 new replies' && placed(live) && live.toLive !== null && faded(b) && faded(live), { slkLook, b, live });
  // The cursor on it (i, Shift+Tab): the slk look's ring for a button.
  await page.key('i');
  await page.key('Tab', { shift: true });
  const bright = await ring('stream', '--ink-name');
  check(`${at}: with the cursor on it the button has the slk look's ring for a button: 2 px of its neutral bright`, bright.on && bright.same, bright);
  await page.asReader('(document.activeElement?.blur?.(), true)');
  await inThread();
  await page.key('e', { ctrl: true });
  await until(() => js("document.documentElement.dataset.look === 't3'"));
  if (await page.banner()) await page.endHold();
}
{
  const at = "the button, 1440x900 thread view, a theme's picture on the reply box, 800 px above the end";
  if (!process.env.FOLLOW_ONLY || new RegExp(process.env.FOLLOW_ONLY).test(at)) {
    // The theme is a setting slk keeps (the stub's, lib.mjs), which the
    // page reads again as its window gets the focus (settings.js).
    const pick = (id) => {
      if (id) s.settings['page.theme'] = id;
      else delete s.settings['page.theme'];
      return js("(dispatchEvent(new Event('focus')), 0)");
    };
    await load();
    await mode('thread', 1440, 900);
    await pick('harbor-night');
    // The room the box keeps for the theme's picture (themes.js, keepRoom).
    const themed = await until(() => js("!!document.documentElement.style.getPropertyValue('--decor-room')"));
    if (await page.banner()) await page.endHold();
    await wheelToEnd();
    await wheel(-800);
    st.replies = 2;
    push('thread');
    await settle();
    const b = await button('stream');
    st.live = 'Claude is thinking...';
    push('live');
    await settle();
    const live = await button('stream');
    console.log(`${at}: two replies: the button ${JSON.stringify(b)}, with the typing line ${JSON.stringify(live)}`);
    check(`${at}: two replies: the button's bottom edge is 8 px above the band the picture stands in, centred on the box; with the typing line, 8 px above that`,
      themed && !!b && b.shown && b.toBox - b.toBand > 0 && Math.abs(b.toBand - 8) <= 0.5 && Math.abs(b.off) <= 1 && b.within && placed(live) && live.toLive !== null, { themed, b, live });
    await pick('');
    await until(() => js("!document.documentElement.style.getPropertyValue('--decor-room')"));
    if (await page.banner()) await page.endHold();
  }
}
// ---------- His own message ----------
// He sends from above the end: the column goes to its end as slk takes
// the send, as Slack's does, his message comes in whole above the box
// with no button, and what comes after is followed. An edit he saves
// from above the end moves nothing.
const posted = async (type, from) => {
  await until(() => s.posts.slice(from).some((p) => p.type === type));
  return s.posts.slice(from).find((p) => p.type === type);
};
for (const [col, id, box, type] of [['thread', 'stream', 'reply box', 'reply'], ['conversation', 'chan-stream', "conversation's box", 'send']]) {
  const at = `his own message, 1440x900 slack view, 800 px above the end of the ${col}`;
  if (process.env.FOLLOW_ONLY && !new RegExp(process.env.FOLLOW_ONLY).test(at)) continue;
  await load();
  await mode('slack', 1440, 900);
  if (col === 'conversation') await page.asReader('(slk.focusColumn(channel), true)');
  await wheelToEnd(id);
  await wheel(-800, id);
  const before = await gapOf(id);
  const from = s.posts.length;
  await page.key('i');
  await page.type('On my way to kiosk 2.');
  await page.key('Enter');
  const p = await posted(type, from);
  await settle(id);
  const sent = await gapOf(id);
  console.log(`${at}: he sends from the ${box}: gap ${before} -> ${sent}`);
  check(`${at}: he sends from the ${box} (i, his words, Enter): the ${col} goes to its end`, before > 700 && !!p && sent < 1, { before, sent, post: p?.type });
  // slk shows his message, then someone else's comes.
  if (p) st.outcomes.push([p.id, 'done']);
  if (col === 'thread') st.ownReply = true;
  else st.chanNew = 1;
  push(col === 'thread' ? 'thread' : 'channel', 'outcomes');
  await settle(id);
  const own = { gap: await gapOf(id), b: await button(id) };
  if (col === 'thread') {
    st.ownReply = false;
    st.replies = 2;
  } else st.chanNew = 2;
  push(col === 'thread' ? 'thread' : 'channel');
  await settle(id);
  const next = { gap: await gapOf(id), b: await button(id) };
  check(`${at}: his message, then the next one, each come in at the end with no button`, own.gap < 1 && !!own.b && !own.b.shown && next.gap < 1 && !!next.b && !next.b.shown, { own, next });
  await page.key('Escape');
  if (await page.banner()) await page.endHold();
}
{
  const at = 'his own message, 1440x900 thread view, 800 px above the end';
  if (!process.env.FOLLOW_ONLY || new RegExp(process.env.FOLLOW_ONLY).test(at)) {
    await load({ ownFillers: true });
    await mode('thread', 1440, 900);
    await wheelToEnd();
    await wheel(-800);
    // A message of his wholly in view: a press selects it, E edits it.
    const mine = await js(`(() => {
      const r = document.getElementById('stream').getBoundingClientRect();
      const m = [...document.querySelectorAll('#thread article.msg.own')].find((m) => { const b = m.getBoundingClientRect(); return b.top >= r.top && b.bottom <= r.bottom; });
      if (!m) return null;
      const b = m.querySelector('.body').getBoundingClientRect();
      return { id: m.id, point: [Math.round(b.left + 20), Math.round(b.top + 5)] };
    })()`);
    let got = { mine };
    if (mine) {
      await page.mouse(...mine.point, true);
      await settle();
      const before = { top: await topOf('stream', mine.id), gap: await gapOf('stream'), selected: await selected() };
      const from = s.posts.length;
      await page.key('E');
      const begin = await posted('begin-edit', from);
      const ts = mine.id.slice(2);
      const text = 'Note on the receipt layout: the footer prints the dock number twice.';
      st.edit = [begin?.id || '', ts, text];
      st.outcomes.push([begin?.id || '', 'done']);
      push('outcomes', 'edit');
      const open = await until(() => js("document.activeElement === document.querySelector('.editor textarea')"));
      const more = ' I checked it on kiosk 2 and on kiosk 4 with the roll nearly out, and again after the driver was put back: the same on both, every time the paper sensor flickers while the footer prints.';
      await page.type(more);
      await page.key('Enter');
      const save = await posted('edit', from);
      st.edited[ts] = text + more;
      st.edit = ['', '', ''];
      st.outcomes.push([save?.id || '', 'done']);
      push('thread', 'outcomes', 'edit');
      await until(() => js("!document.querySelector('.editor textarea')?.checkVisibility()"));
      await settle();
      const after = { top: await topOf('stream', mine.id), gap: await gapOf('stream'), b: await button('stream'), text: await js(`document.getElementById(${JSON.stringify(mine.id)})?.querySelector('.body')?.textContent.length ?? 0`) };
      got = { mine, before, open, saved: save?.text === text + more, after };
      console.log(`${at}: an edit of his saved: his message ${before.top} -> ${after.top} px from the stream's top, gap ${before.gap} -> ${after.gap}`);
    }
    check(`${at}: he saves an edit of a message of his (E, more words, Enter): nothing he reads moves, the thread stays above its end, and there is no button`,
      !!got.before && got.before.selected === mine.id && got.open && got.saved && got.after.text > 150 && Math.abs(got.after.top - got.before.top) < 1 && got.after.gap > 700 && !!got.after.b && !got.after.b.shown, got);
    if (await page.banner()) await page.endHold();
  }
}
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
