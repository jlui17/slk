// Every press shows at once that it was taken (CLAUDE.md): each row of
// feedback/table.mjs is pressed as a person presses it, against a slk
// that takes the request (202) and says nothing more until the check
// does. One frame after the press the page's sign (pending.js:
// aria-busy="true") is on what was pressed, its pressed fill reads
// against the ground, and the arc is in the icon's place or what the arc
// will replace is drawn dim; the same press again sends
// nothing more (for a type slk takes again while the first waits, it
// goes again); for a request that moves the keys the key line names the
// wait; nothing beside what was pressed moves, from before the press to
// after slk's answer; the sign goes when slk says done, when it refuses
// (the reason in view, beside what was pressed), when it gives no answer, when it lets go of the
// outcome (words that say so in view) and when he stops waiting (Esc, or
// a click on the key line's "Esc Stop waiting"), after which the same
// press sends again; the arc is one arc (one stroke, its middle on the
// middle of what it replaces, no wider than that); with no answer the words say
// what to do next, by the kind of act. A name a row owes must fail:
// one that passes fails the check until its mark comes off the table.
// Run on lib.mjs's stub and headless Chrome; every person and message is
// invented.
//
//   node tools/pagetest/feedback.mjs   (tools/page-test.sh runs every check)
//   ONLY=react,copy node tools/pagetest/feedback.mjs   (only those types)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, esc, fixture, movers } from './lib.mjs';
import { presses } from './feedback/table.mjs';

const fx = (name) => fs.readFileSync(fixture('merged', 'thread', name), 'utf8');
const state = { outcomes: [], fails: false, hangs: false, over: {} };
// over is a part as slk drew it again since the fixture's.
const parts = Object.fromEntries(['channel', 'channel-head', 'channel-box', 'head', 'thread', 'box', 'list', 'links'].map((n) => [n, () => state.over[n] ?? fx(`${n}.html`)]));
parts.outcomes = () => `<div>${state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('')}</div>`;
// Jump (Ctrl+P): slk's part for it, and the one conversation its finder
// answers every query with.
parts.jump = () => '<i data-team="T1" data-gen="1" data-wait="300"></i>';
const jumpRows = [{ id: 'C10', group: 'rest', unread: false, html: '<span class="g" aria-hidden="true"><svg class="i" viewBox="0 0 16 16"><path d="M6.2 2.5 4.8 13.5M11.2 2.5 9.8 13.5M2.8 6h10.9M2.3 10h10.9"/></svg></span><span class="nm">rentals</span>' }];
// TAKES is how long slk takes to say it has a request: far inside the
// page's 10 s (pending.js, answerWithin), which end at that word, and
// long enough that a page that gave up too soon has.
const TAKES = 300; // ms
// slk takes each request into its queue (202), or with fails its server
// answers an error with no words, as when slk is not there to take it (a
// connection cut under a POST is one Chrome sends again, so that is not
// played); with hangs it never answers the POST at all; the check says
// what becomes of it.
const s = await stub({
  answersMovers: true, part: (n) => parts[n]?.(), parts: Object.keys(parts),
  action: (b, res) => {
    if (state.hangs) return;
    res.statusCode = state.fails ? 502 : 202;
    setTimeout(() => res.end(), TAKES);
  },
  other(name, req, res) {
    if (!name.startsWith('jump?')) return false;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ team: 'T1', rows: jumpRows }));
    return true;
  },
});
const page = await browser({ width: 1440, height: 900 });
const { js, key } = page;
// eventually waits until test, the check's own, holds; until waits for an
// expression of the page's.
const eventually = async (test, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) if (await test()) return true;
  return false;
};
const until = (expr, ms) => eventually(() => js(expr), ms);
const sent = (type) => s.posts.filter((p) => p.type === type);
// outcome has slk say where the requests ids (or the one id) stand.
const outcome = (ids, st, why = '') => {
  state.outcomes = [ids].flat().map((id) => [id, st, why]);
  s.push('outcomes', { by: '' });
};
// Words in view: a text of the page that holds them, drawn inside the
// window.
const inView = (words) => js(`(() => {
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (!n.data.includes(${JSON.stringify(words)})) continue;
    const r = n.parentElement.getBoundingClientRect();
    if (r.width && r.height && r.top >= 0 && r.bottom <= innerHeight && getComputedStyle(n.parentElement).visibility === 'visible') return true;
  }
  return false;
})()`);
// boxOf is where the page draws words (the text that holds them), and
// signBox where the thing that carries the sign is, or the message it is
// in: [left, top, right, bottom], or null.
const boxOf = (words) => js(`(() => {
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (!n.data.includes(${JSON.stringify(words)})) continue;
    const r = n.parentElement.getBoundingClientRect();
    if (r.width && r.height) return [r.left, r.top, r.right, r.bottom];
  }
  return null;
})()`);
const signBox = (on) => js(`(() => { const e = [...document.querySelectorAll('[aria-busy="true"].taken')].find((x) => x.matches(${JSON.stringify(on)})); const r = (e?.closest('article.msg') || e)?.getBoundingClientRect(); return r ? [r.left, r.top, r.right, r.bottom] : null; })()`);
// near says whether two boxes are within 80 px of each other, both ways.
const near = (a, b) => !!a && !!b && Math.max(a[0] - b[2], b[0] - a[2]) <= 80 && Math.max(a[1] - b[3], b[1] - a[3]) <= 80;
const noSign = `!document.querySelector('[aria-busy="true"].taken')`;
// gone says the sign went and words are in view.
const gone = (words) => eventually(async () => (await js(noSign)) && (await inView(words)), 2000);
// said is the whole sentence that holds words, as the page draws it.
const said = (words) => js(`(() => {
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) if (n.data.includes(${JSON.stringify(words)}) && n.parentElement.getClientRects().length) return n.parentElement.textContent.trim();
  return '';
})()`);
const refusal = 'Slack said no to the check.';
// How long slk then takes to say what came of it, where the check asks
// more of a press than its first frames.
const ANSWERS_AFTER = 1000; // ms
const lostWords = 'slk did not say how this ended. It may have gone through: check before you do it again.';

// fresh loads the page for one pass of row and watches its posts: one
// frame after each, whether the sign is on what the row names, in view.
async function fresh(row) {
  state.outcomes = [];
  state.fails = false;
  state.hangs = false;
  state.over = {};
  s.posts.length = 0;
  await page.open(s.url);
  await until(`!!document.querySelector('#col-chan article.msg') && !!slk.chosen()`);
  await js(`(() => {
    window.framed = [];
    // A computed colour's parts: [r, g, b, alpha], each 0 to 1.
    const parts = (c) => {
      const n = (c.match(/-?[\\d.]+(?:e-?\\d+)?/g) || []).map(Number);
      const srgb = c.startsWith('color(');
      return [...n.slice(0, 3).map((x) => (srgb ? x : x / 255)), n.length > 3 ? n[3] : 1];
    };
    const lum = (c) => c.slice(0, 3).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((t, x, i) => t + x * [0.2126, 0.7152, 0.0722][i], 0);
    // The ground under e: the first colour behind it that is not clear.
    const ground = (e) => {
      for (let n = e.parentElement; n; n = n.parentElement) {
        const c = parts(getComputedStyle(n).backgroundColor);
        if (c[3] === 1) return c;
      }
      return [1, 1, 1, 1];
    };
    // fill: the pressed fill reads against the ground at 1.2 to 1 or more
    // (a message's is its card's), or a primary button keeps its own
    // colour, thinner.
    const fill = (e) => {
      const cs = e.matches('article.msg') ? getComputedStyle(e, '::before') : getComputedStyle(e);
      if (e.matches('.btn.main') && cs.backgroundImage === 'none') { const a = parts(cs.backgroundColor)[3]; return a > 0 && a < 1; }
      const over = cs.backgroundImage.match(/gradient\\(((?:rgba?|color)\\([^)]*\\))/);
      if (!over) return false;
      const [o, g] = [parts(over[1]), ground(e)];
      const mixed = g.slice(0, 3).map((x, i) => x + (o[i] - x) * o[3]);
      const [hi, lo] = [lum(mixed), lum(g)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05) >= 1.2;
    };
    // first: beyond the fill, the frame shows the arc (in an icon's or a
    // glyph's place) or what the arc will replace drawn dim.
    const first = (e) => !!e.querySelector('svg.taken-arc') || [e, ...e.children].some((x) => Number(getComputedStyle(x).opacity) <= 0.5 || parts(getComputedStyle(x).webkitTextFillColor)[3] <= 0.5);
    slk.posted((a) => requestAnimationFrame(() => {
      const e = [...document.querySelectorAll('[aria-busy="true"].taken')].find((x) => {
        const r = x.getBoundingClientRect();
        return x.matches(${JSON.stringify(row.on || '*')}) && r.width > 0 && r.top >= 0 && r.bottom <= innerHeight;
      });
      framed.push({ type: a.type, on: !!e, fill: !!e && fill(e), first: !!e && first(e) });
    }));
  })()`);
  for (const p of row.setup || []) await press(p);
}
// press does p, { keys } or { click: selector }, as a reader who looks
// before he clicks: once the control has been still long enough for a
// click on it to act. { until: expression, still: selector } waits for
// what a press before it asked slk for (a layer's rows), and until a
// press on the first of them acts.
async function press(p) {
  if (p.until) {
    await until(p.until, 3000);
    await page.untilClickActs(await js(`(() => { const r = document.querySelector(${JSON.stringify(p.still)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`));
    return;
  }
  if (!p.click) {
    // 'Ctrl+K' is K with Ctrl held; any other is the key itself.
    for (const k of p.keys) await (k.startsWith('Ctrl+') ? key(k.slice(5).toLowerCase(), { ctrl: true }) : key(k));
    return;
  }
  const at = await js(`(() => { const r = document.querySelector(${JSON.stringify(p.click)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  await page.untilClickActs(at);
  await page.mouse(at[0], at[1], true);
}
// pressed presses row and gives the request slk got, or null.
async function pressed(row) {
  const n = sent(row.type).length;
  await press(row.press);
  await eventually(() => sent(row.type).length > n);
  return sent(row.type)[n] || null;
}

// boxes is where what row presses and everything beside it in its parent
// are drawn (the arc apart, which takes a place that is there already).
const boxes = (row) => js(`(() => {
  const el = document.querySelector(${JSON.stringify(row.press.click || 'article.msg.sel')});
  return JSON.stringify([...(el?.parentElement.children || [])].filter((c) => !c.matches('.taken-arc')).map((c) => { const r = c.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((n) => Math.round(n * 2) / 2); }));
})()`);

// arcOf is the arc on what row presses, and what it replaces there,
// measured without the page's own sums: the arc's box, its stroke as the
// screen draws it, and the box of what is not drawn under it: an icon's
// or a glyph column's own, else its words, and for an emoji or first
// glyphs their ink, found by drawing them.
const arcOf = (row) => js(`(() => {
  const e = [...document.querySelectorAll('[aria-busy="true"].taken')].find((x) => x.matches(${JSON.stringify(row.on)}));
  const arcs = [...(e?.querySelectorAll('svg.taken-arc') || [])];
  if (arcs.length !== 1) return { arcs: arcs.length };
  // The arc turns, so its box on the screen is wider than the arc: its
  // size is its own, and its middle the middle of that box.
  const a = arcs[0].getBoundingClientRect();
  const [aw, ah] = [parseFloat(getComputedStyle(arcs[0]).width), parseFloat(getComputedStyle(arcs[0]).height)];
  const path = getComputedStyle(arcs[0].querySelector('path'));
  const out = { arc: [a.left + (a.width - aw) / 2, a.top + (a.height - ah) / 2, aw, ah], stroke: path.strokeWidth, scales: path.vectorEffect !== 'non-scaling-stroke', atEnd: arcs[0].classList.contains('at-end') };
  const what = e.querySelector('.taken-slot') || e;
  if (what.matches('svg, .g')) {
    const r = what.getBoundingClientRect();
    return { ...out, room: [r.left, r.top, r.width, r.height] };
  }
  const range = document.createRange();
  let [l, t, r, b] = [Infinity, Infinity, -Infinity, -Infinity];
  const w = document.createTreeWalker(what, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (!n.data.trim() || n.parentElement.closest('.busy')) continue;
    range.selectNodeContents(n);
    for (const q of range.getClientRects()) [l, t, r, b] = [Math.min(l, q.left), Math.min(t, q.top), Math.max(r, q.right), Math.max(b, q.bottom)];
  }
  if (!(r > l)) return { ...out, room: null };
  if (what.matches('.emoji, .taken-first')) {
    const cs = getComputedStyle(what);
    const c = document.createElement('canvas');
    [c.width, c.height] = [480, 240];
    const ctx = c.getContext('2d');
    ctx.scale(5, 5);
    ctx.font = slk.canvasFont(cs);
    ctx.fillText(what.textContent, 20, 34);
    const px = ctx.getImageData(0, 0, 480, 240).data;
    const cols = [];
    for (let x = 0; x < 480; x++) for (let y = 0; y < 240; y++) if (px[(y * 480 + x) * 4 + 3] > 24) { cols.push(x); break; }
    if (cols.length) [l, r] = [l + cols[0] / 5 - 20, l + (cols.at(-1) + 1) / 5 - 20];
  }
  return { ...out, room: [l, t, r - l, b - t] };
})()`);
// arcHolds: one arc, its stroke 1.5 px however large the arc is; square,
// 13 px wide at most and no wider or taller than what it replaces; its
// middle on the middle of that.
async function arcHolds(row) {
  const a = await arcOf(row);
  if (!a.arc || a.stroke !== '1.5px' || a.scales) return false;
  if (a.atEnd) return true;
  if (!a.room) return false;
  const [x, y, w, h] = a.arc;
  const [rx, ry, rw, rh] = a.room;
  const near = (p, q) => Math.abs(p - q) <= 0.5;
  return near(w, h) && w <= 13.01 && w <= rw + 0.5 && h <= rh + 0.5 && near(x + w / 2, rx + rw / 2) && near(y + h / 2, ry + rh / 2);
}

const only = (process.env.ONLY || '').split(',').filter(Boolean);
let owed = 0;
for (const row of presses.filter((r) => !only.length || only.includes(r.type))) {
  const got = {}; // name -> whether it holds
  const mover = movers.includes(row.type);

  // slk says done.
  await fresh(row);
  const drawn = [await boxes(row)];
  let p = await pressed(row);
  drawn.push(await boxes(row));
  await until(`framed.some((f) => f.type === ${JSON.stringify(row.type)})`, 1000);
  const inFrame = (name) => js(`framed.some((f) => f.type === ${JSON.stringify(row.type)} && f[${JSON.stringify(name)}])`);
  got.frame = !!p && !!row.on && (await inFrame('on'));
  got.fill = got.frame && (await inFrame('fill'));
  got.first = got.frame && (await inFrame('first'));
  if (p) {
    if (mover) got.line = await until(`(() => { const w = document.querySelector('.keyline .hints > .opening'); return w?.textContent === ${JSON.stringify(row.line)} && getComputedStyle(w).visibility === 'visible'; })()`, 1500);
    // A second press the page itself refuses (the first opened a layer
    // over what was pressed) sends nothing either.
    for (const again of row.repeat || [row.press]) await press(again).catch(() => {});
    await sleep(200);
    // One slk takes again while the first waits (takesAgain) goes again.
    got.second = sent(row.type).length === (row.takesAgain ? 2 : 1);
    await sleep(200); // the arc is drawn by now, where it waits 150 ms
    drawn.push(await boxes(row));
    if (row.on) got.arc = await arcHolds(row);
    if (row.on && !got.arc) got.arcSaw = await arcOf(row);
    outcome(sent(row.type).map((q) => q.id), 'done');
    if (row.on && !row.stays) got.ends = await until(noSign);
    if (row.on && !row.stays && !got.ends) got.endsSaw = { posts: s.posts.map((q) => q.type), signed: await js(`[...document.querySelectorAll('[aria-busy="true"].taken')].map((e) => e.tagName + '#' + e.id)`) };
    else await until(`outcomes.some((o) => o.id === ${JSON.stringify(p.id)} && o.state === 'done')`);
    drawn.push(await boxes(row));
    if (row.on) got.still = drawn.every((d) => d === drawn[0] && d !== '[]');
  }

  // slk refuses it.
  await fresh(row);
  p = await pressed(row);
  if (p) {
    await sleep(ANSWERS_AFTER);
    const pressedAt = row.on ? await signBox(row.on) : null;
    outcome(p.id, 'refused', refusal);
    got.refused = await gone(refusal);
    got.beside = near(pressedAt, await boxOf(refusal));
  }

  // slk does not answer.
  await fresh(row);
  state.fails = true;
  p = await pressed(row);
  if (p) got.noanswer = await gone('did not answer');
  // What the words tell him to do next goes by the kind of act.
  if (p) got.again = (row.changes ? /^slk did not answer\. Check .+ before you .+ again\.$/ : /^slk did not answer\. Press .+ again\.$/).test(await said('did not answer'));
  if (p && !got.noanswer) got.noanswerSaw = { sign: !(await js(noSign)), posts: sent(row.type).length, says: await js(`[...document.querySelectorAll('.note, .toast, [role="status"], [role="alert"]')].map((e) => e.textContent.trim().slice(0, 90)).filter(Boolean).slice(0, 4)`) };

  // slk names the outcome, then lets go of it: its log no longer reaches
  // back, and the snapshot it serves has no outcome for the request.
  await fresh(row);
  p = await pressed(row);
  if (p) {
    await sleep(ANSWERS_AFTER);
    outcome(p.id, 'pending');
    await until(`outcomes.some((o) => o.id === ${JSON.stringify(p.id)})`);
    state.outcomes = [];
    s.commits = [];
    s.version += 4;
    s.push('outcomes', { by: '' });
    got.lost = await gone(lostWords);
  }

  // He stops waiting (Esc) for a request that moves the keys: the sign
  // goes, and the same press sends again.
  const stops = mover && !!row.on && !row.stays;
  if (stops) {
    await fresh(row);
    p = await pressed(row);
    if (p && (await until('!!slk.chosen()?.waiting', 1500))) {
      await key('Escape');
      const off = await until(noSign, 1000);
      await press(row.press).catch(() => {});
      got.stopped = off && (await eventually(() => sent(row.type).length === 2, 1500));
    }
    // A click on the key line's "Esc Stop waiting" does what Esc does.
    await fresh(row);
    p = await pressed(row);
    if (p && (await until(`!!slk.chosen()?.waiting && !!document.querySelector('#keyline .hints > .opening')`, 1500))) {
      const stop = await js(`(() => { const r = [...document.querySelectorAll('#keyline .hints > *')].find((x) => x.textContent.includes('Stop waiting'))?.getBoundingClientRect(); return r ? [r.left + r.width / 2, r.top + r.height / 2] : null; })()`);
      if (stop) await page.mouse(stop[0], stop[1], true);
      const off = await until(noSign, 1000);
      await page.mouse(4, 4, false);
      await press(row.press).catch(() => {});
      got.clickstops = off && (await eventually(() => sent(row.type).length === 2, 1500));
    }
  }

  // A row with nothing pressed on the page has no sign to end.
  const names = ['frame', ...(row.on ? ['fill', 'first', 'arc'] : []), 'second', ...(mover ? ['line'] : []), ...(row.on ? ['still'] : []), ...(row.on && !row.stays ? ['ends'] : []), 'refused', ...(row.on ? ['beside'] : []), 'noanswer', 'again', 'lost', ...(stops ? ['stopped', 'clickstops'] : [])];
  const owes = row.owes || [];
  const fails = names.filter((n) => !got[n] && !owes.includes(n));
  const paid = names.filter((n) => got[n] && owes.includes(n));
  owed += owes.length;
  check(`${row.type}, by ${row.way}: slk got it`, !!p, p ? '' : { posts: s.posts.map((q) => q.type), line: await js(`document.querySelector('.keyline').innerText.replace(/\\s+/g, ' ').slice(0, 160)`) });
  check(`${row.type}, by ${row.way}: ${names.filter((n) => !owes.includes(n)).join(', ')} hold`, !fails.length, { fails, got });
  if (owes.length) check(`${row.type}, by ${row.way}: what the table says it owes (${owes.join(', ')}) still fails; a name that passes comes off the row's owes`, !paid.length, { paid });
}
// A sentence long enough to wrap, under a row of the list: its next
// line starts under its words, and its sign sits on the first line's
// middle, left of the words.
if (!only.length) {
  const row = presses.find((r) => r.type === 'open-conversation');
  const long = 'Slack said no to the check, in a sentence that is long enough to go on to a second line under the row.';
  await fresh(row);
  const p = await pressed(row);
  outcome(p.id, 'refused', long);
  await gone(long);
  const drawn = await js(`(() => {
    const n = [...document.querySelectorAll('.note')].find((x) => x.textContent.includes(${JSON.stringify(long)}));
    const range = document.createRange();
    range.selectNodeContents(n);
    const lines = [...range.getClientRects()].filter((r) => r.width > 0);
    const mark = getComputedStyle(n, '::before');
    const at = n.getBoundingClientRect();
    return { lefts: [...new Set(lines.map((r) => Math.round(r.left * 2) / 2))], tops: new Set(lines.map((r) => Math.round(r.top))).size, markRight: at.left + parseFloat(mark.left) + parseFloat(mark.width), markMid: at.top + parseFloat(mark.top) + parseFloat(mark.height) / 2, lineMid: lines[0].top + lines[0].height / 2 };
  })()`);
  check('a sentence that wraps goes on under its words, and its sign sits on the middle of the first line, left of the words', drawn.tops > 1 && drawn.lefts.length === 1 && drawn.markRight <= drawn.lefts[0] && Math.abs(drawn.markMid - drawn.lineMid) <= 2, drawn);
}
// A pressed message's card, in the dark theme and the light one: every
// outline of a thing in it reads against the card's fill at 1.2 to 1 or
// more, the bar the fill itself is held to.
if (!only.length) {
  const row = presses.find((r) => r.type === 'mark-unread');
  for (const theme of ['dark', 'light']) {
    await page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
    // The message with an app's buttons and its APP badge: a click puts
    // the keys on it, wherever the last pass left them.
    await fresh({ ...row, setup: [{ click: '#col-main article.msg:has(button.press) .body p' }] });
    const p = await pressed(row);
    await sleep(ANSWERS_AFTER); // slk has not answered yet
    const faint = await js(`(() => {
      const parts = (c) => { const n = (c.match(/-?[\\d.]+(?:e-?\\d+)?/g) || []).map(Number); const srgb = c.startsWith('color('); return [...n.slice(0, 3).map((x) => (srgb ? x : x / 255)), n.length > 3 ? n[3] : 1]; };
      const lum = (c) => c.slice(0, 3).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((t, x, i) => t + x * [0.2126, 0.7152, 0.0722][i], 0);
      const over = (top, under) => under.slice(0, 3).map((x, i) => x + (top[i] - x) * top[3]);
      const e = document.querySelector('article.msg[aria-busy="true"].taken');
      if (!e) return ['no pressed card'];
      let ground = [1, 1, 1, 1];
      for (let n = e.parentElement; n; n = n.parentElement) { const c = parts(getComputedStyle(n).backgroundColor); if (c[3] === 1) { ground = c; break; } }
      const card = getComputedStyle(e, '::before');
      const veil = card.backgroundImage.match(/gradient\\(((?:rgba?|color)\\([^)]*\\))/);
      let fill = over(parts(card.backgroundColor), ground);
      if (veil) fill = over(parts(veil[1]), fill);
      const out = [];
      for (const x of e.querySelectorAll('.main *')) {
        const cs = getComputedStyle(x);
        if (x.closest('.acts') || !x.getClientRects().length || cs.visibility !== 'visible' || cs.borderTopStyle === 'none' || !parseFloat(cs.borderTopWidth)) continue;
        const edge = parts(cs.borderTopColor);
        if (!edge[3]) continue;
        const [hi, lo] = [lum(over(edge, fill)), lum(fill)].sort((p, q) => q - p);
        const ratio = (hi + 0.05) / (lo + 0.05);
        if (ratio < 1.2) out.push(x.tagName.toLowerCase() + '.' + x.className + ' ' + cs.borderTopColor + ' ' + ratio.toFixed(2));
      }
      return out;
    })()`);
    check(`${theme}: every outline inside a pressed message's card reads against the card's fill at 1.2 to 1 or more`, !!p && !faint.length, faint);
  }
  await page.cdp('Emulation.setEmulatedMedia', { features: process.env.PAGE_TEST_THEME ? [{ name: 'prefers-color-scheme', value: process.env.PAGE_TEST_THEME }] : [] });
}
// tenSeconds keeps the page's 10 s timers (the bound on a wait: pending.js,
// press.js) for the check to run: elapse runs them.
const tenSeconds = () => js(`(() => { const st = setTimeout; window.later10 = []; window.setTimeout = (f, ms, ...a) => (ms === 10000 ? (later10.push(f), 0) : st(f, ms, ...a)); })()`);
const elapse = () => js('(later10.splice(0).forEach((f) => f()), 0)');
if (!only.length) {
  // A press slk takes again while the first waits (again in pageActions:
  // reply, send, attach, react) is not held back by the first.
  const react = presses.find((r) => r.type === 'react');
  await fresh(react);
  let p = await pressed(react);
  // slk took it and draws the reaction as his; Slack has not answered.
  const chip = '<button type="button" class="react" data-emoji="eyes" title=":eyes:" aria-pressed="false"><span class="emoji">👀</span>2</button>';
  const his3 = fx('channel.html').replace(chip, chip.replace('class="react"', 'class="react mine"').replace('aria-pressed="false"', 'aria-pressed="true"').replace('</span>2<', '</span>3<'));
  state.over.channel = his3;
  state.outcomes = [[p.id, 'pending', '']];
  s.push('channel', 'outcomes'); // the request's own commit, as slk's is
  const his = await until(`!!document.querySelector('#col-chan button.react.mine[data-emoji="eyes"]')`);
  await sleep(500); // past the double click's time (page.js, multiClick), or it is one with the press before
  await press({ click: '#col-chan button.react[data-emoji="eyes"]' });
  check('a reaction taken back off while Slack has not answered the first press: slk gets the second react, which it takes (it toggles)', his && (await eventually(() => sent('react').length === 2, 1500)), { his, reacts: sent('react').length });
  // Two presses on a reaction before slk draws anything, then slk takes
  // the first and draws the reaction as his: the second still waits, and
  // the sign is on the reaction he pressed, not on its message.
  await fresh(react);
  p = await pressed(react);
  await press({ click: '#col-chan button.react[data-emoji="eyes"]' });
  await eventually(() => sent('react').length === 2, 1500);
  const [one, two] = sent('react').map((q) => q.id);
  state.over.channel = his3;
  state.outcomes = [[one, 'done', ''], [two, 'pending', '']];
  s.push('channel', 'outcomes');
  await until(`!!document.querySelector('#col-chan button.react.mine[data-emoji="eyes"]')`);
  await sleep(400);
  const signs = () => js(`(() => {
    const pill = document.querySelector('#col-chan button.react[data-emoji="eyes"]');
    const msg = pill?.closest('article.msg');
    const time = msg?.querySelector('time.time');
    return { pill: !!pill && pill.matches('.taken[aria-busy="true"]') && !!pill.querySelector('.emoji.taken-slot > .taken-arc'), reads: pill?.textContent, card: !!msg?.matches('.taken, [aria-busy]'), time: !!time && !time.matches('.taken-slot, .taken-dim') && !time.querySelector('.taken-arc') };
  })()`);
  const waits = await signs();
  // slk takes the second: the reaction is off again, and nothing waits.
  state.over.channel = fx('channel.html');
  state.outcomes = [[one, 'done', ''], [two, 'done', '']];
  s.push('channel', 'outcomes');
  await until(`!document.querySelector('#col-chan button.react.mine[data-emoji="eyes"]')`);
  await sleep(200);
  const rests = await signs();
  check('the sign stays on a reaction slk drew again as his while its second press waits (the arc in its emoji\'s place, its message at rest with its time drawn), and goes when slk answers that one', waits.pill && !waits.card && waits.time && waits.reads === '👀3' && !rests.pill && !rests.card && rests.time && rests.reads === '👀2', { waits, rests });

  const [box, send] = ['#col-chan textarea', '#col-chan .send'];
  const sendReads = () => js(`document.querySelector(${JSON.stringify(send)}).textContent`);
  await fresh({});
  await press({ click: box });
  await page.type('one');
  await press({ click: send });
  await eventually(() => sent('send').length === 1);
  // slk took it: the box empties and takes his next words.
  outcome(sent('send').map((q) => q.id), 'pending');
  await until(`document.querySelector(${JSON.stringify(box)}).value === '' && !document.querySelector(${JSON.stringify(box)}).readOnly`);
  await press({ click: box });
  await page.type('two');
  const reads = await sendReads();
  await press({ click: send });
  const both = await eventually(() => sent('send').length === 2, 1500);
  await sleep(ANSWERS_AFTER); // slk has it: the next load of the page finds no message cut off on its way
  check('a second message by a click on Send while Slack has not answered the first: slk gets both, and Send reads "Send ↵" over the second', both && reads === 'Send ↵', { texts: sent('send').map((q) => q.text), reads });

  // An app's button that waits for the app keeps its own sign when
  // another press signs its message.
  const app = presses.find((r) => r.type === 'press');
  const signOf = () => js(`(() => { const b = document.querySelector('#col-chan button.press.main'); return { arc: b.querySelectorAll('svg.taken-arc').length, busy: b.getAttribute('aria-busy') }; })()`);
  await fresh(app);
  p = await pressed(app);
  // Slack took the press: the keys wait no more, the button waits for
  // the app.
  outcome(p.id, 'done');
  await until(`outcomes.some((o) => o.id === ${JSON.stringify(p.id)} && o.state === 'done')`);
  await sleep(300); // its arc is drawn
  const alone = await signOf();
  await press({ click: '#col-chan article.msg:has(button.press.main) .body p' });
  await key('U');
  const marked = await eventually(() => sent('mark-unread').length === 1, 1500);
  await sleep(300); // the card's arc is drawn
  const beside = await signOf();
  outcome(sent('mark-unread').map((q) => q.id), 'done');
  await until(`!document.querySelector('article.msg[aria-busy="true"]')`);
  const after = await signOf();
  check("an app's button that waits keeps its arc while U signs its message, and after slk answers the U", marked && [alone, beside, after].every((x) => x.arc === 1 && x.busy === 'true'), { marked, alone, beside, after });

  // The line that says the app has not answered names the button by its
  // label, not by the word the sign put in it.
  await fresh(app);
  await tenSeconds();
  p = await pressed(app);
  outcome(p.id, 'done');
  await until(`outcomes.some((o) => o.id === ${JSON.stringify(p.id)} && o.state === 'done')`);
  await sleep(ANSWERS_AFTER);
  const says = await js(`document.querySelector(${JSON.stringify(app.press.click)}).textContent`);
  await press(app.press); // Slack took the first: the button takes a press again, while it says Sending
  await eventually(() => sent('press').length === 2);
  outcome(sent('press').map((q) => q.id), 'done');
  await until(`outcomes.filter((o) => o.state === 'done').length === 2`);
  await elapse();
  await eventually(() => inView('has not answered yet'), 1500);
  const quiet = await said('has not answered yet');
  check("an app's button pressed again while it says Sending: the line names it by its label, \"Slack took Approve.\"", says.endsWith('Sending') && sent('press').length === 2 && quiet === 'Slack took Approve. Refund Desk has not answered yet.', { says, presses: sent('press').length, quiet });

  // Every wait has an end: a request slk never answers (its POST does
  // not return) and that does not move the keys (those have Esc) ends
  // after 10 s, with words, and the same press sends again.
  const mark = presses.find((r) => r.type === 'mark-unread');
  await fresh(mark);
  await tenSeconds();
  state.hangs = true;
  p = await pressed(mark);
  const signed = await until(`!!document.querySelector('article.msg[aria-busy="true"].taken')`, 1000);
  await key('U');
  await sleep(200);
  const once = sent('mark-unread').length === 1 && !(await js(noSign));
  await elapse();
  const ended = await gone('did not answer');
  const words = await said('did not answer');
  state.hangs = false;
  await key('U');
  const again = await eventually(() => sent('mark-unread').length === 2, 1500);
  check('a request slk never answers, by U: after 10 s the sign goes, words say what to do next, and U sends again', signed && once && ended && /^slk did not answer\. Check .+ before you .+ again\.$/.test(words) && again, { signed, once, ended, words, again });

  // Each that tracks a request hears its outcome, though one before it
  // throws.
  await fresh(mark);
  p = await pressed(mark);
  await js(`(() => { window.heard = []; slk.track(${JSON.stringify(p.id)}, () => { throw new Error('thrown by the check'); }); slk.track(${JSON.stringify(p.id)}, (st) => heard.push(st)); })()`);
  outcome(p.id, 'done');
  const heard = await until(`heard.includes('done')`, 1500);
  check('a tracker that throws does not keep the outcome from the ones after it (slk.track)', heard, await js('heard'));
}
const errors = page.scriptErrors().filter((e) => !/thrown by the check/.test(JSON.stringify(e)));
check('no script fails', !errors.length, errors.slice(0, 5));
console.log(`INFO feedback: ${presses.length} presses held, ${owed} owed names among them`);
done();
// page-test: skips areas=feedback
