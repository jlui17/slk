// The open thread's state in the t3 look (threadstate.js, threadstate.css),
// drawn from the parts slk renders (fixture/threadstate/<state>, written
// by internal/ui's TestThreadStateFixtures): the header's controls
// (Snooze, Settle and Unpin, or Pin), the sentence under it, the New
// line, and "No thread is open". The sentence says what the open row
// says; the controls act on the thread they were drawn for, through
// P1.4's moves and P1.5's pin-thread-in-place, and move no keyboard, even when
// slk answers late; a key does nothing while a box has the cursor; Esc
// steps out one level at a time, the thread to the sidebar; a part that
// comes while the reader types takes nothing from the box. The agent's
// pill and strip are not drawn on a pinned thread. Every state is shot
// at 1440, 1100 and 760, where the whole header shows. The slk look
// draws none of it. Run on lib.mjs's stub and headless Chrome; every
// name is invented.
//
//   node tools/pagetest/threadstate.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import path from 'node:path';
import { lookOf, stub, browser, check, done, sleep, esc, fixture } from './lib.mjs';

const base = (n) => fs.readFileSync(path.join(fixture('merged', 'thread'), `${n}.html`), 'utf8');
const fx = (st, n) => fs.readFileSync(fixture('threadstate', st, `${n}.html`), 'utf8');
const keyOf = (st) => fx(st, 'thread-state').match(/data-thread="([^"]*)"/)?.[1] ?? '';
const OPEN = keyOf('agent-waits'); // the open thread in every state but another and none
const OTHER = keyOf('another');
const [CH, TS] = OPEN.split('/');
// The reader's own reply in the open thread (a question: Delete message?).
const OWN = [...fx('agent-waits', 'thread').matchAll(/<article class="msg" id="m-([\d.]+)"/g)][1][1];
const own = (html) => html.replace(`<article class="msg" id="m-${OWN}"`, `<article class="msg own" id="m-${OWN}"`);

// The channel slk shows beside the thread: the open thread's root and a
// thread that is not pinned, each with its replies line, for the agent's
// pills.
const NOTPINNED = `${CH}/1796831000.000100`;
const root = (ts, who, text) => `<article class="msg" id="c-${ts}"><time class="time" title="Today">9:00<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">${who}</span></div><div class="body"><p>${text}</p><button type="button" class="replies"><span>5 replies</span></button></div></div></article>`;
const channelHTML = `<div class="msgs" data-team="T1" data-thread="${CH}/">${root(TS, 'Mei-Lin Castell', 'Receipt printer retries on a paper jam.')}${root(NOTPINNED.split('/')[1], 'Owen Pike', 'The rental kiosk shows yesterday\'s prices.')}</div>`;
const agentsHTML = `<div class="agents" data-team="T1"><i data-thread="${OPEN}" data-state="waits" data-agent="Claude" data-title="Receipt printer retries on a paper jam" data-status="Asked you a question"></i><i data-thread="${NOTPINNED}" data-state="working" data-agent="Claude" data-title="Rental kiosk prices" data-status=""></i></div>`;

const state = { name: 'agent-waits', outcomes: [], answer: {}, over: {}, held: [] };
const fromState = (n) => () => state.over[n] ?? (n === 'thread' ? own(fx(state.name, n)) : fx(state.name, n));
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel-box'].map((n) => [n, () => base(n)])),
  box: fromState('box'),
  channel: () => channelHTML,
  agents: () => agentsHTML,
  head: fromState('head'),
  thread: fromState('thread'),
  pinned: fromState('pinned'),
  'thread-state': fromState('thread-state'),
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>',
};
const answer = (id, st, why = '') => {
  state.outcomes.push([id, st, why]);
  s.push('outcomes');
};
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
    // A held answer comes when the check says (answer()).
    if (state.hold) return state.held.push(b);
    const [st, why] = state.answer[b.type] || ['done', ''];
    answer(b.id, st, why);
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
// show has slk send state name's parts (over: some of them otherwise),
// and waits for the page to draw the thread. slk moved on its own: a
// thread it put under his keys holds them (page.js), and his Esc goes on.
const show = async (name, over = {}) => {
  state.name = name;
  state.over = over;
  s.push('head', 'thread', 'box', 'pinned', 'thread-state');
  const want = (over.thread ?? fx(name, 'thread')).match(/data-thread="([^"]*)"/)?.[1] ?? '';
  const ok = await until(() => js(`(document.querySelector('#thread > .msgs')?.dataset.thread ?? '') === ${JSON.stringify(want)} && !!document.querySelector('#pinned .pn-row')`));
  await sleep(150);
  return ok;
};
const posted = (from, type) => s.posts.slice(from).filter((p) => !type || p.type === type);
const moves = ['settle-thread', 'unsettle-thread', 'snooze-thread', 'wake-thread', 'unpin-thread', 'pin-thread', 'pin-thread-in-place'];
const keyboardAt = () => js(`(() => { const a = document.activeElement; return { col: slk.col.id, sel: slk.selected()?.id || '', cursor: a === document.body ? 'body' : a.tagName + '#' + a.id + '.' + a.className, list: slk.list.active(), pinned: slk.pinnedList.active() ? slk.rows.lists.find((l) => l.name === 'pinned').key() : '', top: slk.top()?.name || '' }; })()`);
// drawn is what the page draws of the part now.
const drawn = () => js(`(() => {
  const c = document.querySelector('#head .ts-controls');
  const sen = document.querySelector('.ts-row .ts-sentence');
  const vis = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  return {
    for: c?.dataset.for ?? '',
    controls: c ? [...c.querySelectorAll('[data-action]')].filter(vis).map((b) => b.dataset.action) : [],
    title: vis(document.querySelector('#head .ts-title')) ? document.querySelector('#head .ts-title .tt').textContent : '',
    sentence: vis(sen) ? sen.textContent.trim() : '',
    kind: sen?.dataset.kind ?? null,
    row: document.querySelector('#pinned .pn-row[aria-current="true"]')?.dataset.kind ?? null,
    none: vis(document.querySelector('.ts-nonerow .ts-none')) ? document.querySelector('.ts-nonerow .ts-none').textContent : '',
    newLine: [...document.querySelectorAll('#thread .ts-new')].filter(vis).map((l) => l.nextElementSibling?.id || ''),
    esc: vis(document.querySelector('#keyline .ts-esc')),
  };
})()`);
// view puts the frame in view v, the reader's act.
const view = async (v) => {
  await page.asReader(`slk.pinned.view(${JSON.stringify(v)})`);
  await sleep(150);
};
// inThread puts the keyboard in the thread's messages, with nothing
// selected and nothing over the page.
const inThread = async () => {
  await page.asReader("(slk.pinnedList.leave(), slk.list.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)");
  await sleep(100);
};
const settle = async () => {
  await until(async () => (await js("document.querySelectorAll('#outcomes i, .toast').length >= 0")));
  await sleep(250);
};

if (look !== 't3') {
  // ---------- the slk look: nothing of it ----------
  await show('agent-waits');
  await page.asReader('(slk.focusColumn(thread), true)');
  const d = await drawn();
  const before = s.posts.length;
  for (const k of ['e', 'w', 'f']) await page.key(k);
  await page.key('Escape');
  await sleep(200);
  check('slk: no controls, no sentence, no New line, no "No thread is open", no Esc hint', !d.controls.length && !d.sentence && !d.title && !d.newLine.length && !d.none && !d.esc, d);
  check('slk: e, w and f send no move of a pinned thread', !posted(before).some((p) => moves.includes(p.type)), posted(before));
  const agentsSlk = await js("({ strip: !!document.querySelector('.agent-strip:not([hidden])')?.getClientRects().length, pills: [...document.querySelectorAll('.agent-pill')].filter((p) => p.getClientRects().length).length })");
  check('slk: the agent\'s strip and both pills show, pinned or not', agentsSlk.strip && agentsSlk.pills === 2, agentsSlk);
  check('no script errors', !page.scriptErrors().length, page.scriptErrors());
  done();
}

// ---------- every state: the sentence says what the row says ----------
const states = fs.readdirSync(fixture('threadstate')).sort();
const wantControls = (st) => {
  if (st === 'none') return [];
  if (st === 'not-pinned') return ['pin-thread-in-place'];
  return [st.startsWith('snoozed') ? 'wake-thread' : 'snooze', st === 'settled' ? 'unsettle-thread' : 'settle-thread', 'unpin-thread'];
};
const sentenceOf = (st) => {
  const m = fx(st, 'thread-state').match(/<p class="ts-sentence".*?<\/p>/s)?.[0] || '';
  return m.replace(/<svg.*?<\/svg>/gs, '').replace(/<[^>]+>/g, '').replace(/&#39;/g, "'").replace(/&amp;/g, '&').trim();
};
const caps = (st) => {
  const c = { 'wake-thread': 'w', 'unsettle-thread': 'e' };
  const b = fx(st, 'thread-state').match(/class="ts-act" data-action="([^"]+)"/)?.[1];
  return b ? c[b] : '';
};
// cut is what of the header and the sentence the window or another
// thing cuts: each control, the sentence's every line and its button,
// the title's place.
const cut = () => js(`(() => {
  const out = [];
  const head = document.getElementById('head').getBoundingClientRect();
  const col = document.querySelector('#col-main').getBoundingClientRect();
  const inside = (r, b) => r.left >= b.left - 0.5 && r.right <= b.right + 0.5 && r.top >= b.top - 0.5 && r.bottom <= b.bottom + 0.5;
  for (const el of document.querySelectorAll('#head .ts-controls [data-action], #head .zoom, #head .x, #head .cmd-more')) {
    if (!el.getClientRects().length) continue;
    const r = el.getBoundingClientRect();
    const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!inside(r, head) || !inside(r, col) || !(el === at || el.contains(at))) out.push({ el: el.dataset.action || el.className, r: [r.left, r.right, r.top, r.bottom] });
  }
  const t = document.querySelector('#head .ts-title');
  if (t?.getClientRects().length) {
    const r = t.getBoundingClientRect();
    const c = document.querySelector('#head .ts-controls')?.getBoundingClientRect();
    if (r.width < 60 || (c && r.right > c.left + 0.5)) out.push({ el: 'title', r: [r.left, r.right], controls: c && c.left });
  }
  const p = document.querySelector('.ts-row .ts-sentence');
  if (p?.getClientRects().length) {
    const row = document.querySelector('.ts-row').getBoundingClientRect();
    if (p.scrollWidth > p.clientWidth + 1) out.push({ el: 'sentence', scroll: p.scrollWidth, width: p.clientWidth });
    for (const el of p.querySelectorAll('.w, .tx, .ts-act')) for (const r of el.getClientRects()) if (!inside(r, row) || !inside(r, col)) out.push({ el: el.className, r: [r.left, r.right, r.top, r.bottom] });
  }
  return out;
})()`);
const shotAll = async (name, widths = [1440, 1100, 760]) => {
  const cuts = {};
  for (const w of widths) {
    await page.size(w, 900);
    await sleep(150);
    await page.shot(`threadstate-${name}-${w}.png`);
    const c = await cut();
    if (c.length) cuts[w] = c;
  }
  await page.size(1440, 900);
  await sleep(100);
  return cuts;
};

// geo is where the line under the title and what follows it sit: the
// sentence's height and how many lines it takes, the top of its label's
// words and of its sentence's first words (one font size, so one top is
// one baseline), and the top of the day divider and the first message.
const geo = () => js(`(() => {
  const r1 = (n) => Math.round(n * 10) / 10;
  const words = (el) => { if (!el) return null; const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n = w.nextNode(); while (n && !n.data.trim()) n = w.nextNode(); if (!n) return null;
    const r = document.createRange(); r.selectNodeContents(n); const b = r.getClientRects()[0]; return b ? r1(b.top) : null; };
  const p = document.querySelector('.ts-row .ts-sentence');
  if (!p?.getClientRects().length) return null;
  const tx = p.querySelector('.tx');
  // The lines the sentence takes: its words' own (a Range gives a box a
  // line, the element one box), and one more when it sits under its label.
  const range = document.createRange(); range.selectNodeContents(tx);
  const tops = new Set([...range.getClientRects()].map((r) => Math.round(r.top)));
  const w = p.querySelector('.w');
  if (w && tx.getBoundingClientRect().top >= w.getBoundingClientRect().bottom - 1) tops.add('under its label');
  const top = (sel) => { const el = document.querySelector(sel); return el?.getClientRects().length ? r1(el.getBoundingClientRect().top) : null; };
  return { height: r1(p.getBoundingClientRect().height), lines: tops.size, label: words(p.querySelector('.w')), text: words(tx), button: !!p.querySelector('.ts-act'), day: top('#thread .day'), first: top('#thread .msg') };
})()`);
const geos = {};
const seen = {};
for (const st of states) {
  await show(st);
  await view('thread');
  await inThread();
  const d = await drawn();
  seen[st] = d;
  const g = await geo();
  if (g) geos[st] = g;
  const kindsAgree = st === 'none' || st === 'not-pinned' || (d.kind === (d.row === 'time' ? '' : d.row));
  const words = st === 'none' ? d.none === 'No thread is open. Press n for New thread, or pick a row in the sidebar.' && !d.sentence && !d.controls.length
    : d.sentence === sentenceOf(st) + caps(st) && d.for === keyOf(st) && JSON.stringify(d.controls) === JSON.stringify(wantControls(st));
  check(`${st}: the sentence is slk's ("${sentenceOf(st) || d.none}"), the controls are ${wantControls(st).join(', ') || 'none'}${st === 'none' || st === 'not-pinned' ? '' : ', and the sentence says what the open row says'}`, kindsAgree && words, { d, want: sentenceOf(st) });
  const cuts = await shotAll(st);
  check(`${st}: at 1440, 1100 and 760 nothing of the header, its controls or the sentence is cut or covered`, !Object.keys(cuts).length, cuts);
}

// ---------- one height, one baseline ----------
// A state changes the line's words, not where the messages sit: every
// sentence that fits one line (at 1440 all but a parked thread's, which
// is long and ends in a button) is one height, with a label, a chip or
// neither, so the day divider and the first message keep their y when
// the status changes, as it does at each start and end of a session's
// turn. And the label's words sit on the baseline of the sentence's.
{
  const one = Object.entries(geos).filter(([, g]) => g.lines === 1 && !g.button);
  // The thread that is not pinned has the agent's strip over its messages.
  const of = (k, but = '') => [...new Set(one.filter(([st]) => st !== but).map(([, g]) => g[k]))];
  check(`the line under the title is one height in each of the ${one.length} states whose sentence fits one line, and the day divider and the first message sit at one y`,
    one.length >= 12 && of('height').length === 1 && of('day', 'not-pinned').length === 1 && of('first', 'not-pinned').length === 1, Object.fromEntries(one.map(([st, g]) => [st, [g.height, g.day, g.first]])));
  const labelled = Object.entries(geos).filter(([, g]) => g.label !== null);
  check(`in each of the ${labelled.length} states with a label, the label's words and the sentence's sit on one baseline`,
    labelled.length >= 10 && labelled.every(([, g]) => Math.abs(g.label - g.text) <= 0.5), Object.fromEntries(labelled.map(([st, g]) => [st, [g.label, g.text]])));
  if (process.env.PAGE_TEST_GEO) console.log('GEO ' + JSON.stringify(geos));
}

// ---------- the rank: messages first, one calm line, quiet icons ----------
await show('agent-waits');
await view('thread');
await inThread();
const rank = await js(`(() => {
  const px = (el, p) => parseFloat(getComputedStyle(el)[p]);
  const title = document.querySelector('#head .ts-title .tt');
  const tx = document.querySelector('.ts-row .tx');
  const body = document.querySelector('#thread .msg .body p');
  const sen = document.querySelector('.ts-row .ts-sentence');
  const icons = [...document.querySelectorAll('#head .ts-controls .ts-ctl')];
  return {
    title: px(title, 'fontSize'), sentence: px(tx, 'fontSize'), body: px(body, 'fontSize'), txWeight: px(tx, 'fontWeight'),
    lines: Math.round((sen.getBoundingClientRect().height - px(sen, 'paddingTop') - px(sen, 'paddingBottom') - px(sen, 'borderBottomWidth')) / px(sen, 'lineHeight')),
    names: icons.map((b) => getComputedStyle(b.querySelector('.nm')).display), tips: icons.map((b) => b.title),
    hints: [...document.querySelectorAll('#hints > *')].map((h) => h.textContent.trim()),
  };
})()`);
check('the sentence is smaller than the messages and regular, on one line; the controls are icons with their label in a tooltip and in the key line',
  rank.sentence < rank.body && rank.sentence < rank.title && rank.txWeight <= 450 && rank.lines === 1 && rank.names.every((d) => d === 'none') && rank.tips.every(Boolean)
  && ['e Settle', 'w Snooze', 'f Unpin'].every((h) => rank.hints.includes(h)), rank);

// ---------- one measure: header, sentence, messages and box ----------
// In the thread view the open thread takes the pane: its title row, the
// sentence, the first message and the reply box share one left and one
// right edge, a centred measure of 696 px at most, and the header's last
// control ends on that right edge.
const edges = () => js(`(() => {
  const lr = (el) => { const r = el.getBoundingClientRect(); return [r.left, r.right]; };
  const row = [...document.querySelectorAll('#head .head-in > *')].filter((el) => el.getClientRects().length);
  const pane = lr(document.getElementById('col-main'));
  return { title: [lr(document.querySelector('#head .ts-title'))[0], lr(row.at(-1))[1]], sentence: lr(document.querySelector('.ts-row .ts-sentence')),
    message: lr(document.querySelector('#thread article.msg')), box: lr(document.getElementById('box-shell')), pane };
})()`);
const measures = {};
for (const w of [1440, 1100, 760]) {
  await page.size(w, 900);
  await sleep(150);
  measures[w] = await edges();
}
await page.size(1440, 900);
await sleep(100);
const oneMeasure = Object.values(measures).every((m) => {
  const [l, r] = m.message;
  const centred = Math.abs((l - m.pane[0]) - (m.pane[1] - r)) <= 1;
  return r - l <= 696.5 && centred && ['title', 'sentence', 'box'].every((k) => Math.abs(m[k][0] - l) <= 1 && Math.abs(m[k][1] - r) <= 1);
});
check('at 1440, 1100 and 760 the title row, the sentence, the first message and the reply box share one centred measure, 696 px at most, and the last control ends on its right edge', oneMeasure, measures);

// ---------- the Slack view: one labelled control ----------
for (const st of ['agent-waits', 'not-pinned']) {
  await show(st);
  await view('slack');
  await inThread();
  const d = await drawn();
  const label = await js("[...document.querySelectorAll('#head .ts-controls [data-action]')].filter((b) => b.getClientRects().length).map((b) => b.textContent.trim())");
  const want = st === 'not-pinned' ? ['Pinf'] : ['Unpinf'];
  check(`Slack view, ${st}: one labelled control, "${want[0].slice(0, -1)} f", and no sentence`, JSON.stringify(label) === JSON.stringify(want) && !d.sentence, { label, d });
  const cuts = await shotAll(`slack-${st}`);
  check(`Slack view, ${st}: at 1440, 1100 and 760 the control is not cut or covered`, !Object.keys(cuts).length, cuts);
}
await view('thread');

// ---------- the controls act on the thread they were drawn for ----------
// A click (a real one) sends the move on the drawn thread, and the
// keyboard, the cursor and the selection stay where they were.
const clicks = [
  ['agent-waits', '#head .ts-controls [data-action="settle-thread"]', 'settle-thread', {}],
  ['agent-waits', '#head .ts-controls [data-action="unpin-thread"]', 'unpin-thread', {}],
  ['settled', '.ts-row .ts-act', 'unsettle-thread', {}],
  ['settled', '#head .ts-controls [data-action="unsettle-thread"]', 'unsettle-thread', {}],
  ['snoozed', '.ts-row .ts-act', 'wake-thread', {}],
  ['snoozed', '#head .ts-controls [data-action="wake-thread"]', 'wake-thread', {}],
  ['not-pinned', '#head .ts-controls [data-action="pin-thread-in-place"]', 'pin-thread-in-place', {}],
  ['another', '#head .ts-controls [data-action="settle-thread"]', 'settle-thread', {}],
];
for (const [st, sel, type, fields] of clicks) {
  await show(st);
  await inThread();
  await page.asReader("(select(document.querySelector('#thread .msg:last-of-type')), true)");
  const was = await keyboardAt();
  const from = s.posts.length;
  await page.click(sel);
  await sleep(250);
  const sent = posted(from);
  const [ch, ts] = keyOf(st).split('/');
  const ok = sent.length === 1 && sent[0].type === type && sent[0].team === 'T1' && sent[0].channel === ch && sent[0].thread === ts
    && Object.entries(fields).every(([k, v]) => sent[0][k] === v);
  check(`${st}: a click on ${sel.includes('ts-act') ? 'the sentence\'s button' : 'the header\'s ' + type} sends ${type} for the drawn thread, and moves no keyboard, cursor or selection`, ok && JSON.stringify(await keyboardAt()) === JSON.stringify(was), { sent, was, now: await keyboardAt() });
}

// The keys, with the keyboard in the thread: the move the header shows.
for (const [st, k, type] of [['agent-waits', 'e', 'settle-thread'], ['settled', 'e', 'unsettle-thread'], ['snoozed', 'w', 'wake-thread'], ['agent-waits', 'f', 'unpin-thread'], ['not-pinned', 'f', 'pin-thread-in-place']]) {
  await show(st);
  await inThread();
  const was = await keyboardAt();
  const from = s.posts.length;
  await page.key(k);
  await sleep(250);
  const sent = posted(from);
  check(`${st}: ${k} sends ${type} for the drawn thread, and moves no keyboard`, sent.length === 1 && sent[0].type === type && sent[0].thread === TS && JSON.stringify(await keyboardAt()) === JSON.stringify(was), { sent, was });
}

// A refusal says why, and moves nothing.
await show('agent-waits');
await inThread();
state.answer['settle-thread'] = ['refused', 'slk cannot settle a thread it is still reading.'];
await page.key('e');
const refusal = await until(() => js("[...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('slk cannot settle a thread it is still reading.'))"));
delete state.answer['settle-thread'];
check('a refused move says slk\'s reason in a toast', refusal, await js("[...document.querySelectorAll('.toast')].map((t) => t.textContent)"));

// ---------- the thread changes under the header ----------
// slk opened another thread, and its messages came before its state:
// the old state draws nothing over the new thread, and no key or click
// acts on either; once the state comes, the controls act on the new one.
await show('agent-waits');
await inThread();
await show('agent-waits', { thread: own(fx('another', 'thread')), head: fx('another', 'head') });
const apart = await drawn();
let from = s.posts.length;
for (const k of ['e', 'f']) await page.key(k);
await sleep(250);
check('slk opened another thread and its state has not come: no controls, no sentence, and e and f send nothing', !apart.controls.length && !apart.sentence && !posted(from).some((p) => moves.includes(p.type)), { apart, sent: posted(from) });
await show('another');
from = s.posts.length;
await page.key('e');
await sleep(250);
check('its state came: e settles the thread that is drawn now', posted(from).length === 1 && posted(from)[0].thread === OTHER.split('/')[1], posted(from));

// ---------- the snooze menu, from the header ----------
// w (or Snooze) opens the sidebar's snooze menu under the header's
// Snooze; when slk opens another thread meanwhile, the menu still
// snoozes the thread it was opened for.
await show('agent-waits');
await inThread();
// The mouse rests away from the header, so no control shows its hover.
await page.mouse(1000, 660);
await page.key('w');
await sleep(200);
const menuAt = () => js(`(() => {
  const m = document.querySelector('.pn-menu[data-menu="snooze"]');
  const c = document.querySelector('#head .ts-controls [data-action="snooze"]');
  const b = c.getBoundingClientRect();
  const r = m.getBoundingClientRect();
  return { open: !m.hidden, top: r.top, under: b.bottom, left: r.left, bl: b.left, br: b.right, right: r.right, items: m.querySelectorAll('.pn-si').length, top_: slk.top()?.name, expanded: c.getAttribute('aria-expanded'), look: getComputedStyle(c).backgroundColor };
})()`);
const underIt = (m) => m.open && m.items > 0 && m.top >= m.under && m.top - m.under < 12 && m.right > m.bl - 1 && m.left < m.br + 1 && m.top_ === 'pinned-snooze' && m.expanded === 'true';
const menus = { 1440: await menuAt() };
await page.shot('threadstate-snooze-menu-1440.png');
for (const w of [1100, 760]) {
  await page.size(w, 900);
  await sleep(200);
  menus[w] = await menuAt();
  await page.shot(`threadstate-snooze-menu-${w}.png`);
}
await page.size(1440, 900);
await sleep(150);
const settleLook = await js(`getComputedStyle(document.querySelector('#head .ts-controls [data-action="settle-thread"]')).backgroundColor`);
check('w opens the sidebar\'s snooze menu just under the header\'s Snooze, over its span, on top of the keys, at 1440 and after the window narrows to 1100 and 760; while it is open the Snooze shows open (aria-expanded, the pressed look) and Settle does not',
  Object.values(menus).every(underIt) && Object.values(menus).every((m) => m.look !== settleLook), { menus, settleLook });
await show('another');
const stillOpen = await js("!document.querySelector('.pn-menu[data-menu=\"snooze\"]').hidden");
from = s.posts.length;
await page.click('.pn-menu[data-menu="snooze"] .pn-si');
await sleep(250);
const snoozed = posted(from);
check('slk opened another thread while the menu was open: the menu stays, and its choice snoozes the thread it was opened for', stillOpen && snoozed.length === 1 && snoozed[0].type === 'snooze-thread' && snoozed[0].thread === TS && !!snoozed[0].until, { stillOpen, snoozed });

// Clicked, the header's Snooze opens the same menu, and moves no keyboard.
await show('agent-waits');
await inThread();
let was = await keyboardAt();
await page.click('#head .ts-controls [data-action="snooze"]');
await sleep(200);
const clicked = await js("!document.querySelector('.pn-menu[data-menu=\"snooze\"]').hidden");
await page.key('Escape');
await sleep(150);
const closedExpanded = await js(`document.querySelector('#head .ts-controls [data-action="snooze"]').getAttribute('aria-expanded')`);
check('a click on Snooze opens the snooze menu; Esc closes it, and the Snooze no longer shows open; the keyboard is where it was', clicked && closedExpanded === 'false' && JSON.stringify(await keyboardAt()) === JSON.stringify(was), { clicked, closedExpanded, was, now: await keyboardAt() });
// A click outside the menu the header's Snooze opened closes it, as a
// click outside any menu does (menus-outside.mjs), and does nothing else.
await page.click('#head .ts-controls [data-action="snooze"]');
await sleep(200);
const reopened = await js("!document.querySelector('.pn-menu[data-menu=\"snooze\"]').hidden");
const beside = await js(`(() => { const m = document.querySelector('.pn-menu[data-menu="snooze"]'); for (const p of document.querySelectorAll('#thread article.msg .body p')) { const r = p.getBoundingClientRect(); const x = Math.round(r.left + Math.min(r.width / 2, 60)), y = Math.round(r.top + r.height / 2); const at = r.width && document.elementFromPoint(x, y); if (at && p.contains(at) && !m.contains(at)) return [x, y]; } return null; })()`);
from = s.posts.length;
if (beside) await page.mouse(beside[0], beside[1], true);
await sleep(200);
const shut = await js(`({ hidden: document.querySelector('.pn-menu[data-menu="snooze"]').hidden, expanded: document.querySelector('#head .ts-controls [data-action="snooze"]').getAttribute('aria-expanded') })`);
if (!shut.hidden) await page.key('Escape'); // a menu left open would take the next cells' keys
check('a click on a message beside the snooze menu the header\'s Snooze opened closes it and sends nothing, and the Snooze no longer shows open', reopened && !!beside && shut.hidden && shut.expanded === 'false' && !posted(from).length, { reopened, beside, shut, sent: posted(from).map((p) => p.type) });

// ---------- a key does nothing while a box has the cursor ----------
await show('agent-waits');
await inThread();
await page.key('i');
await sleep(150);
from = s.posts.length;
for (const k of ['e', 'w', 'f']) await page.key(k);
await sleep(250);
const box = await js("({ text: document.activeElement?.value, box: document.activeElement?.matches('#compose textarea'), menu: !document.querySelector('.pn-menu[data-menu=\"snooze\"]').hidden })");
check('with the cursor in the reply box, e, w and f type (slk keeps the draft) and send no move and open no menu', box.box && box.text === 'ewf' && !box.menu && !posted(from).some((p) => moves.includes(p.type)), { box, sent: posted(from) });

// ---------- the part comes while the reader types ----------
// slk sends the thread's state (settled, then back) while he types: the
// cursor, the text and its caret stay, and Enter still sends the reply.
await page.asReader("(slk.caret(document.activeElement, 1, 1), true)");
const typing = () => js("(() => { const a = document.activeElement; return { box: a?.matches('#compose textarea'), text: a?.value, at: [a?.selectionStart, a?.selectionEnd] }; })()");
const beforeTyping = await typing();
state.over = { 'thread-state': fx('settled', 'thread-state') };
s.push('thread-state');
await page.type('x');
await sleep(300);
const during = await typing();
const settledDrawn = (await drawn()).controls;
state.over = {};
s.push('thread-state');
await sleep(300);
check('the state comes while he types: the box keeps the cursor and its text, the caret moves only by what he typed, and the controls follow slk', beforeTyping.box && during.box && during.text === 'exwf' && during.at.join() === '2,2' && settledDrawn.includes('unsettle-thread'), { beforeTyping, during, settledDrawn });
from = s.posts.length;
await page.key('Enter');
await sleep(300);
// The box asks slk how its text will read (draft-preview, a read: box.js
// asks as he types, and a send shown at once asks for words slk has not
// drawn yet). An ask to the box's own thread with his words is no act;
// one to another place, or with other words, fails the row.
const [openCh, openTs] = OPEN.split('/');
const toOpen = (p) => p.team === 'T1' && p.channel === openCh && p.thread === openTs;
const entered = posted(from);
const acts = entered.filter((p) => !(p.type === 'draft-preview' && toOpen(p) && p.text === 'exwf'));
check('Enter in the box still sends the reply, and nothing else', acts.length === 1 && acts[0].type === 'reply' && toOpen(acts[0]) && acts[0].text === 'exwf', entered);
await page.key('Escape');

// ---------- a move's answer comes late ----------
// slk answers the settle after he has moved on: nothing moves.
await show('agent-waits');
await inThread();
state.hold = true;
await page.key('e');
await sleep(150);
await page.key('j');
await page.key('j');
await sleep(150);
was = await keyboardAt();
state.hold = false;
for (const b of state.held.splice(0)) answer(b.id, 'done');
state.name = 'settled';
s.push('pinned', 'thread-state');
await sleep(400);
check('the settle\'s answer and the settled state come after he moved on: the keyboard, the cursor and the selection stay', JSON.stringify(await keyboardAt()) === JSON.stringify(was) && (await drawn()).controls.includes('unsettle-thread'), { was, now: await keyboardAt() });
state.hold = true;
await page.key('e');
await sleep(150);
await page.key('k');
was = await keyboardAt();
state.hold = false;
for (const b of state.held.splice(0)) answer(b.id, 'refused', 'slk cannot un-settle it now.');
await sleep(400);
const lateRefusal = await js("[...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('slk cannot un-settle it now.'))");
check('a refusal that comes late says why, and moves nothing', lateRefusal && JSON.stringify(await keyboardAt()) === JSON.stringify(was), { was, now: await keyboardAt() });

// ---------- Esc steps out one level at a time ----------
// From a menu, a question, the box and the thread: each Esc closes or
// leaves one, and the thread's Esc goes to the sidebar, on the open
// thread's row; the sidebar's Esc is P1.4's.
await show('agent-waits');
await inThread();
const walk = [];
const walkFrom = s.posts.length;
const step = async (name) => {
  const before = await keyboardAt();
  await page.key('Escape');
  await sleep(200);
  walk.push({ name, before, after: await keyboardAt() });
};
await page.key('w');
await sleep(150);
await step('menu');
await page.asReader(`(select(document.getElementById('m-${OWN}')), true)`);
await page.key('D');
await until(() => js("slk.top()?.name?.includes('delete') || false"));
await step('question');
await page.key('i');
await sleep(150);
await page.type('dock');
await step('box');
const boxKept = await js("document.querySelector('#compose textarea').value === 'dock'");
await step('thread');
await page.shot('threadstate-esc-sidebar-1440.png');
await step('sidebar');
const [wMenu, wQuestion, wBox, wThread, wSide] = walk;
const oneLevel = wMenu.before.top === 'pinned-snooze' && wMenu.after.top === '' && wMenu.after.col === 'thread' && !wMenu.after.pinned
  && wQuestion.before.top.includes('delete') && wQuestion.after.top === '' && wQuestion.after.col === 'thread' && wQuestion.after.sel === `m-${OWN}`
  && wBox.before.cursor.startsWith('TEXTAREA') && wBox.after.cursor === 'body' && wBox.after.col === 'thread' && !wBox.after.pinned
  && wThread.before.col === 'thread' && !wThread.before.pinned && wThread.after.pinned === OPEN
  && wSide.after.col === 'thread' && !wSide.after.pinned;
check('Esc steps out one level each press: the menu closes, the question closes, the box lets the cursor go and keeps its text, the thread goes to the sidebar on the open thread\'s row, the sidebar back to the thread', oneLevel && boxKept, walk);
check('the walk sent no move', !posted(walkFrom).some((p) => moves.includes(p.type)), posted(walkFrom));
await inThread();
await view('thread');
// A toast from an earlier check may still sit in #keyline-right.
const hint = await js(`(() => { const h = document.querySelector('#keyline .ts-esc'), r = document.getElementById('keyline-right');
  return { shown: !!h && !h.hidden && h.getBoundingClientRect().width > 0, next: h?.nextElementSibling?.id, gap: Math.round(r.getBoundingClientRect().left - h.getBoundingClientRect().right), right: [...r.children].filter((c) => !c.hidden && !c.classList.contains('toast')).map((c) => c.textContent).join('').replace(/\\s+/g, ' ').trim() }; })()`);
check('the Esc hint shows in the key line while Esc goes to the sidebar, just before "? All keys", which ends the line as before', hint.shown && hint.next === 'keyline-right' && hint.gap > 0 && hint.right.endsWith('? All keys'), hint);
// All keys spells that key as the key line does: Esc, the page's one
// spelling of it.
await page.key('?');
const escCap = await js(`[...document.querySelectorAll('.allkeys .row')].filter((r) => r.querySelector('.what').textContent.includes('Sidebar, on the open thread')).map((r) => [...r.querySelectorAll('kbd')].map((k) => k.textContent).join(' ') + ' | ' + r.querySelector('.what').textContent)`);
check('All keys names the key that goes to the sidebar Esc, as the key line does, not Escape', escCap.length === 1 && escCap[0].startsWith('Esc | '), escCap);
await page.key('Escape');

// ---------- no key reaches a column the view hides ----------
// The thread view hides the channel and the channel list. With no thread
// open, however the keyboard came there (the window crossed besideFrom,
// or the view changed with the keyboard in the channel or in the list),
// no key acts on what is hidden: the keyboard is in the column that
// shows, the key line names none of the hidden one's keys, the keys
// that column's mode listed (and text and Enter) send slk nothing and
// put the cursor in nothing hidden. Esc goes to the sidebar from there,
// and back in the Slack view the channel has the keyboard again.
const hiddenAt = () => js(`(() => {
  const a = document.activeElement;
  const shows = (el) => !!el && el.getClientRects().length > 0;
  return { col: slk.col.id, colShows: shows(slk.col.closest('.col')), list: slk.list.active(), pinned: slk.pinnedList.active(),
    cursor: a === document.body ? 'body' : a.tagName + '#' + a.id, cursorShows: a === document.body || shows(a),
    hints: [...document.querySelectorAll('#hints > *')].map((h) => h.textContent.replace(/\\s+/g, ' ').trim()) };
})()`);
const channelKeys = ['Move', 'Write', 'Columns', 'Search here'];
await show('none');
await view('slack');
await page.asReader('(slk.pinnedList.leave(), slk.list.leave(), slk.focusColumn(channel), slk.keyline(), true)');
const inSlack = await hiddenAt();
check('with no thread open, the Slack view\'s channel has the keyboard and names its keys', inSlack.col === 'channel' && channelKeys.every((k) => inSlack.hints.some((h) => h.endsWith(k))), inSlack);
for (const [how, into] of [
  ['the window crossed besideFrom', async () => {
    await view('thread');
    await inThread();
    await page.size(1100, 900);
    await sleep(150);
    await page.size(1440, 900);
    await sleep(150);
  }],
  ['the view changed with the keyboard in the channel', async () => {
    await view('slack');
    await page.asReader('(slk.pinnedList.leave(), slk.list.leave(), slk.focusColumn(channel), slk.keyline(), true)');
    await view('thread');
  }],
  ['the view changed with the keyboard in the channel list', async () => {
    await view('slack');
    await page.asReader('(slk.pinnedList.leave(), slk.list.enter(), slk.keyline(), true)');
    await view('thread');
  }],
]) {
  await into();
  const at = await hiddenAt();
  const from = s.posts.length;
  for (const k of ['j', 'k', 'g', 'g', 'G', 'h', 'l', '/', 'i']) await page.key(k);
  await page.type('dock');
  await page.key('Enter');
  await sleep(250);
  const after = await hiddenAt();
  check(`no thread open, ${how}: the keyboard is in the thread's column, the key line names none of the channel's or the list's keys, and j k g g G h l / i, text and Enter send nothing and put the cursor in nothing hidden`,
    at.col === 'thread' && at.colShows && !at.list && !at.hints.some((h) => channelKeys.some((k) => h.endsWith(k)) || h.endsWith('Open') || h.endsWith('Filter'))
      && !posted(from).length && after.col === 'thread' && !after.list && after.cursorShows, { at, after, posts: posted(from) });
  await page.key('Escape');
  await page.key('Escape');
}
await view('thread');
await inThread();
const noneEsc = (await drawn()).esc;
await page.key('Escape');
await sleep(100);
const noneSide = await hiddenAt();
check('no thread open: the key line shows "Esc Sidebar", and Esc moves the keyboard to the sidebar', noneEsc && noneSide.pinned, { noneEsc, noneSide });
await view('slack');
await page.asReader('(slk.pinnedList.leave(), slk.keyline(), true)');
await sleep(100);
const backInSlack = await hiddenAt();
check('back in the Slack view with no thread open, the channel has the keyboard and its keys again', backInSlack.col === 'channel' && backInSlack.colShows && channelKeys.every((k) => backInSlack.hints.some((h) => h.endsWith(k))), backInSlack);
await view('thread');

// ---------- the New line ----------
// Above the reply slk's pane draws its own above; an opened thread at
// its newest message scrolls to it.
await show('new-3');
await inThread();
const nl = await drawn();
const newTS = fx('new-3', 'thread-state').match(/data-new="([^"]*)"/)[1];
check('new-3: one New line, above the first unread reply slk\'s pane marks', nl.newLine.length === 1 && nl.newLine[0] === `m-${newTS}`, { nl, newTS });
for (const st of ['agent-waits', 'quiet', 'none']) {
  await show(st);
  check(`${st}: no New line`, !(await drawn()).newLine.length);
}
// A page opened on a thread at its newest message in a short window:
// the view scrolls so the New line is near its top.
state.name = 'new-3';
await page.size(1100, 360);
await page.open(s.url);
await until(() => js("!!document.querySelector('#thread .ts-new')"));
await sleep(400);
const scroll = await js(`(() => { const l = document.querySelector('#thread .ts-new'); return l ? { top: Math.round(l.getBoundingClientRect().top - stream.getBoundingClientRect().top), scrolled: stream.scrollTop, room: stream.scrollHeight - stream.clientHeight } : null; })()`);
await page.shot('threadstate-new-line-scrolled-1100.png');
check('new-3 opened at its newest message in a short window: the view scrolls so the New line is near its top', scroll && scroll.scrolled > 0 && scroll.top >= 0 && scroll.top <= 24, scroll);
await page.size(1440, 900);

// ---------- the agent's pill and strip ----------
const agentsAt = () => js("({ strip: !!document.querySelector('.agent-strip:not([hidden])')?.getClientRects().length, pills: [...document.querySelectorAll('.agent-pill')].filter((p) => p.getClientRects().length).map((p) => p.closest('article').id) })");
await show('agent-waits');
await view('slack');
const onPinned = await agentsAt();
await show('not-pinned', { pinned: fx('agent-waits', 'pinned').replaceAll(OPEN, `${CH}/1796839999.000100`) });
const onUnpinned = await agentsAt();
check('t3: on a pinned thread the agent\'s strip and pill are not drawn; on a thread that is not pinned they are', !onPinned.strip && JSON.stringify(onPinned.pills) === JSON.stringify([`c-${NOTPINNED.split('/')[1]}`]) && onUnpinned.strip && onUnpinned.pills.length === 2, { onPinned, onUnpinned });
await view('thread');

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=sidebar
