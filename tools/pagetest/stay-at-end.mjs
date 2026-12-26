// stay-at-end: the open thread keeps the reader's place while slk
// changes what is in it or round it, with no act of his. In each row his
// wheel takes the thread's stream to its end (or 60 or 800 px of wheel
// above it), his pointer resting on the messages, then one thing
// changes: the thread's state sentence, the line above the box, a
// reply, an edit, a reaction, the header's reply count, a picture that
// loads late, a draft put back in the box, the typing line, the agent's
// strip, the sidebar's notice, the window's width. Then:
//   at the end: the stream is at its end (scrollHeight - scrollTop -
//     clientHeight under 1 px), and the last message's bottom is where
//     it was against the top of the dock (or lower in the stream by what
//     the change added under it, never under the dock).
//     Where the last message stands where it stood on screen, a press on
//     it 150 ms after the change acts (slk.clickWaits answers 0, as it
//     did before the change).
//   not at the end: the last message wholly in view keeps its distance
//     from the stream's bottom edge (page.js: the stream keeps its bottom
//     edge; what grows below the view moves nothing in it); at a width
//     change, the first message wholly in view keeps its top (keepPlace).
// Before the page kept the streams' places through a batch of marks
// (page.js, notePlaces), a commit that took the state line, the header's
// controls or the New line off and put them back, with a layout read in
// between, left a reader at the end 22 to 57 px short of it.
// Rows in the t3 look's thread view, its Slack view's thread column and
// the slk look, at 1440 and 760. STAY_ONLY=<regex> runs the rows whose
// name matches. Run on lib.mjs's stub and headless Chrome; every name is
// invented.
//
//   node tools/pagetest/stay-at-end.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { stub, browser, check, done, sleep, esc, fixture, shots, deadlineIn } from './lib.mjs';

deadlineIn(900_000);

const base = (n) => fs.readFileSync(path.join(fixture('merged', 'thread'), `${n}.html`), 'utf8');
const ts = (st, n) => fs.readFileSync(fixture('threadstate', st, `${n}.html`), 'utf8');
const KEY = 'C12/1796835120.000100';
const LAST = '1796838720.000100'; // the thread's last reply, its New one in new-1

const filler = (i) => {
  const t = 1796836000 + i * 60;
  return `<article class="msg" id="m-${t}.000100"><time class="time" title="Today">9:${String(10 + (i % 40)).padStart(2, '0')}<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">${i % 2 ? 'Rowan Ashby' : 'Owen Pike'}</span></div><div class="body"><p>Note ${i} on the receipt layout: the footer prints the dock number and the bike's tag twice when the paper runs low.</p></div></div></article>`;
};
const reply = (id, who, text) => `<article class="msg" id="m-${id}"><time class="time" title="Today">9:58<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">${who}</span></div><div class="body"><p>${text}</p></div></div></article>`;

const fresh = () => ({
  ts: 'new-1', // the thread-state fixture
  sessionLine: false, // the line above the box (a session that asks)
  more: '', // replies after the last
  lastText: '', // the last reply's text, '' as the fixture has it
  react: false, // a reaction on the last reply
  image: 0, // a picture with no size in the last reply: its number, a new one each row
  count: '5 replies',
  draft: '',
  live: '',
  agent: false,
  pinned: ts('new-1', 'pinned'),
});
let st = fresh();
const threadHTML = () => {
  let h = ts('new-1', 'thread');
  const at = h.indexOf('<article class="msg" id="m-1796838480.000100"');
  h = h.slice(0, at) + Array.from({ length: 30 }, (_, i) => filler(i)).join('') + h.slice(at);
  const lastAt = h.indexOf(`<article class="msg" id="m-${LAST}"`);
  const was = h.slice(lastAt, h.indexOf('</article>', lastAt) + 10);
  let last = was;
  if (st.lastText) last = last.replace(/<div class="body">.*<\/div><\/div><\/article>$/s, `<div class="body"><p>${st.lastText}</p></div></div></article>`);
  if (st.image) last = last.replace('</div></div></article>', `<p><img src="img/late-${st.image}" alt="kiosk-2-receipt.png"></p></div></div></article>`);
  if (st.react) last = last.replace('</div></div></article>', '<div class="reacts"><button type="button" class="react" data-emoji="eyes" title=":eyes:" aria-pressed="false"><span class="emoji">👀</span>1</button></div></div></div></article>');
  return h.replace(was, last).replace(/<\/div>$/, st.more + '</div>');
};
const stateHTML = () => {
  const h = ts(st.ts, 'thread-state');
  return st.sessionLine ? h.replace('<div class="ts-line" data-slot="line"></div>', '<div class="ts-line" data-slot="line"><div class="ts-sline"><span class="t"><b>Your Claude Code session asks:</b> May it run Bash: make build?</span><button type="button" class="ts-act" data-action="panel" data-key="session">Answer</button></div></div>') : h;
};
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel', 'channel-box'].map((n) => [n, () => base(n)])),
  head: () => ts('new-1', 'head').replace('5 replies', st.count),
  thread: threadHTML,
  box: () => ts('new-1', 'box').replace('data-draft=""', `data-draft="${esc(st.draft)}"`),
  pinned: () => st.pinned,
  'thread-state': stateHTML,
  live: () => `<div class="live"><p data-place="T1 ${KEY}">${esc(st.live)}</p></div>`,
  agents: () => `<div class="agents" data-team="T1">${st.agent ? `<i data-thread="${KEY}" data-state="working" data-agent="Claude" data-title="Kiosk receipt layout" data-status="Reading the printer driver"></i>` : ''}</div>`,
  outcomes: () => '<div></div>',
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
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  other(n, req, res) {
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

// measure: the thread's stream, its distance from its end, the last
// message's bottom against the top of the dock, and the last message
// wholly in view against the stream's bottom edge.
const measure = () => js(`(() => {
  const s = document.getElementById('stream');
  const r = s.getBoundingClientRect();
  const msgs = [...s.querySelectorAll('article.msg')].filter((m) => m.getClientRects().length);
  const lastBox = msgs.at(-1)?.getBoundingClientRect();
  const last = lastBox?.bottom ?? 0;
  const dock = document.getElementById('compose');
  const dockTop = dock.getClientRects().length ? dock.getBoundingClientRect().top : r.bottom;
  const whole = msgs.filter((m) => { const b = m.getBoundingClientRect(); return b.top >= r.top && b.bottom <= r.bottom; });
  const round = (v) => Math.round(v * 10) / 10;
  return {
    gap: round(s.scrollHeight - s.scrollTop - s.clientHeight), lastToDock: round(dockTop - last), last: msgs.at(-1)?.id || '', lastTop: round(lastBox?.top ?? 0), lastBottom: round(last),
    read: whole.at(-1)?.id || '', readToEdge: whole.length ? round(r.bottom - whole.at(-1).getBoundingClientRect().bottom) : 0,
    first: whole[0]?.id || '', firstToTop: whole.length ? round(whole[0].getBoundingClientRect().top - r.top) : 0, shown: s.clientHeight > 0,
  };
})()`);
// edges: where the messages before named now sit, against the stream's
// edges: read's bottom against its bottom edge, first's top against its
// top edge.
const edges = (b) => js(`(() => {
  const s = document.getElementById('stream').getBoundingClientRect();
  const read = document.getElementById(${JSON.stringify(b.read)});
  const first = document.getElementById(${JSON.stringify(b.first)});
  const round = (v) => Math.round(v * 10) / 10;
  return { readToEdge: read ? round(s.bottom - read.getBoundingClientRect().bottom) : null, firstToTop: first ? round(first.getBoundingClientRect().top - s.top) : null };
})()`);

const streamPoint = () => js(`(() => { const r = document.getElementById('stream').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 3)]; })()`);
// still waits until the stream's scroll and size are the same over n
// frames, its scroll having moved from from (a number) or not, at most
// 1.5 s: a wheel's scroll has ended.
const still = (from = null, n = 2) => js(`new Promise((ok) => {
  const s = document.getElementById('stream');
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
const wheel = async (dy) => {
  const [x, y] = await streamPoint();
  const from = await js("document.getElementById('stream').scrollTop");
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', pointerType: 'mouse' });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: dy, pointerType: 'mouse' });
  await still(from);
};
// place: his wheel takes the thread to its end, then up by up.
const place = async (up) => {
  await wheel(3000);
  for (let i = 0; i < 5 && (await measure()).gap >= 1; i++) await wheel(3000);
  if (up) await wheel(-up);
};

// mode puts the page in a look and view with the thread showing, the
// keyboard in it.
// The window is sized again only when a row left it at another width.
const mode = async (m, w) => {
  if ((await js('innerWidth')) !== w) await page.size(w, 900);
  const look = m === 'slk' ? 'slk' : 't3';
  if ((await js('document.documentElement.dataset.look')) !== look) await page.key('e', { ctrl: true });
  if (m === 't3-thread') await page.asReader("slk.pinned.view('thread')");
  if (m === 't3-slack') await page.asReader("slk.pinned.view('slack')");
  await page.asReader('(slk.pinnedList.leave(), slk.list.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)');
  await still();
};

// load starts each row from slk's state as fresh() has it, with from
// set: the page loads once, and slk sends every part again for each row.
let loaded = false;
let pictures = 0;
const load = async (from = {}) => {
  st = { ...fresh(), ...from };
  if (st.image) st.image = ++pictures;
  pictureWaits = [];
  s.push(...Object.keys(parts));
  if (!loaded) await page.open(s.url);
  loaded = true;
  await until(() => js(`(document.querySelector('#thread > .msgs')?.dataset.thread ?? '') === ${JSON.stringify(KEY)} && !!document.querySelector('#pinned .pn-row') && document.querySelectorAll('#thread article.msg').length === ${(threadHTML().match(/<article /g) || []).length}`));
  await still();
};

// The changes: each is slk's (a commit) or the window's, none an act of
// his. grows: it adds below the last message's text, which a reader at
// the end then sees above the dock.
const push = (...names) => s.push(...names);
const causes = [
  { name: 'nothing', go: () => {} },
  { name: 'sentence 1 new to Nothing new, the New line goes', go: () => ((st.ts = 'quiet'), push('thread-state', 'pinned', 'thread')) },
  { name: 'sentence 1 new to Checking', go: () => ((st.ts = 'checking'), push('thread-state')) },
  { name: 'sentence 1 new to Working', everywhere: true, go: () => ((st.ts = 'working'), push('thread-state')) },
  { name: 'sentence 1 new to Waits for you', go: () => ((st.ts = 'session-waits'), push('thread-state')) },
  { name: 'sentence Nothing new to 1 new, the New line comes', from: { ts: 'quiet' }, go: () => ((st.ts = 'new-1'), push('thread-state')) },
  { name: 'session line above the box comes', everywhere: true, go: () => ((st.sessionLine = true), push('thread-state')) },
  { name: 'session line above the box goes', from: { sessionLine: true }, go: () => ((st.sessionLine = false), push('thread-state')) },
  { name: 'a new reply', everywhere: true, grows: true, go: () => ((st.more = reply('1796839000.000100', 'Mei-Lin Castell', 'Kiosk 2 printed it right this time.')), push('thread')) },
  { name: 'the last reply edited longer', grows: true, go: () => ((st.lastText = 'Found it: the driver sends the footer twice when the paper sensor flickers. A fix that waits for the sensor to settle is two lines, as asked. I will test it on kiosk 2 and kiosk 4 before lunch and post what I see.'), push('thread')) },
  { name: 'a reaction on the last reply', grows: true, go: () => ((st.react = true), push('thread')) },
  { name: 'the reply count in the header', everywhere: true, go: () => ((st.count = '6 replies'), push('head')) },
  { name: 'a picture in the last reply loads late', grows: true, from: { image: 1 }, go: () => pictureWaits.splice(0).forEach((f) => f()) },
  { name: 'a draft put back in the box', go: () => ((st.draft = 'Line one of a draft\nline two\nline three'), push('box')) },
  { name: 'the typing line', everywhere: true, go: () => ((st.live = 'Claude is thinking...'), push('live')) },
  { name: 'the agent strip', go: () => ((st.agent = true), push('agents')) },
  { name: 'the sidebar notice', go: () => ((st.pinned = fs.readFileSync(fixture('pinned', 'notice-row.html'), 'utf8')), push('pinned')) },
  { name: 'the window 140 px narrower', everywhere: true, resizes: true, go: async () => page.size((await js('innerWidth')) - 140, 900) },
];

const SHOT = '1440 t3-thread at the end: sentence 1 new to Working';
const rows = [];
for (const w of [1440, 760]) {
  for (const m of ['t3-thread', 't3-slack', 'slk']) {
    for (const [where, up] of [['at the end', 0], ['near the end', 60], ['not at the end', 800]]) {
      for (const c of causes) {
        const name = `${w} ${m} ${where}: ${c.name}`;
        if (process.env.STAY_ONLY && !new RegExp(process.env.STAY_ONLY).test(name)) continue;
        if (up && !c.everywhere) continue;
        await load(c.from || {});
        await mode(m, w);
        await place(up);
        const before = await measure();
        if (name === SHOT) await page.shot('stay-at-end-before.png');
        // A press on the last message soon after the change: how long the
        // still rule would hold it (0: it acts), from a page where it acts
        // before the change.
        const lastPoint = `(() => { const m = [...document.querySelectorAll('#stream article.msg')].at(-1).getBoundingClientRect(); return [Math.round(m.left + m.width / 2), Math.round(m.top + 8)]; })()`;
        await page.untilClickActs(await js(lastPoint));
        await c.go();
        await sleep(150);
        const pressWait = await js(`slk.clickWaits(...${lastPoint})`);
        // What the change moved has settled: six frames alike.
        await still(null, 6);
        const after = await measure();
        if (name === SHOT) await page.shot('stay-at-end-after.png');
        const kept = await edges(before);
        let ok;
        if (!before.shown) ok = true;
        else if (before.gap < 1) {
          ok = after.gap < 1 && (c.grows ? after.lastToDock > 0 && after.lastToDock <= before.lastToDock + 0.5 : Math.abs(after.lastToDock - before.lastToDock) < 1);
          // Where the last message stands where it stood on screen, it
          // did not move for the still rule: a press on it acts.
          if (after.last === before.last && Math.abs(after.lastTop - before.lastTop) < 0.5 && Math.abs(after.lastBottom - before.lastBottom) < 0.5 && pressWait !== 0) ok = false;
        } else if (c.resizes) {
          // A width change wraps the lines anew: the message he reads
          // keeps its top (keepPlace).
          ok = kept.firstToTop !== null && Math.abs(kept.firstToTop - before.firstToTop) < 1;
        } else {
          // Else the stream keeps its bottom edge.
          ok = kept.readToEdge !== null && Math.abs(kept.readToEdge - before.readToEdge) < 1;
        }
        const row = { name, before, after, kept, pressWait };
        rows.push(row);
        console.log(`${ok ? 'ok  ' : 'MOVE'} ${name}: gap ${before.gap} -> ${after.gap}, last to dock ${before.lastToDock} -> ${after.lastToDock}, press waits ${pressWait} ms, read to edge ${before.readToEdge} -> ${kept.readToEdge}, first to top ${before.firstToTop} -> ${kept.firstToTop}${before.shown ? '' : ' (thread not shown)'}`);
        check(`${name}: the reader ${before.gap < 1 ? 'stays at the end' : 'keeps what he reads in place'}`, ok, row);
      }
    }
  }
}
fs.writeFileSync(path.join(shots, 'stay-at-end-rows.json'), JSON.stringify(rows, null, 1));
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=thread
