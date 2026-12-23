// still-shown: what the page holds input for after slk's ordinary
// answers (page.js: slk.seenPaint, slk.shownUntil, admit), which every
// input of tools/pagetest waits out first (lib.mjs, b.seen). The answers:
// the answer to his own switch, a message landing, a reaction, and a
// draft slk saved into the box he is in; none is a move in slk's
// terminal or a load, which start the quiet.
//
//   seenPaint   the page's own task that applies the answer asks
//               slk.seenPaint; when it settles, the same turn reads
//               slk.shownUntil less performance.now(): never ahead. A raw
//               key sent at once then acts, held nowhere.
//   seenPaint ahead
//               where a paint's stamp came before the clock reached it,
//               slk.seenPaint still owes the paint until it does.
//   shownUntil  once the answer showed, slk.shownUntil is its paint's
//               stamp (paintAt) exactly, or, where it stamps none, the
//               page's last stamp or quiet's end, earlier than the answer:
//               no ordinary answer starts a quiet. A raw key sent once the
//               page's clock reaches it acts, held nowhere.
//   over-hold   the paint clock's cost to the reader: after the answer to
//               his own switch, how long after its paint (element timing)
//               a press on a control that did not move is first taken
//               (the stamp, paintAt), held to PAINT_OVER; a press at the
//               paint + PAINT_OVER acts.
//   markers     whenShown's own (page.js): every stamp at its change's
//               presentation + shownSlack, the bound on the markers the
//               page holds, and a marker that never paints.
//   no element timing
//               the page loaded with no 'element' entries keeps the
//               frames rule, and the answers above are still taken.
//
// STILL_SHOWN_N tries of each answer in each of the first two and the
// last (1), and STILL_SHOWN_PAINT_N switches in the over-hold (5): more
// for a closer look at the timings, which came out alike over 5 and 20
// (the over-hold 17 to 65 ms). Invented content.
import { check, page, reset, caughtUp } from './holdwalk/table.mjs';
import { state, s, js, until, sel, P } from './layers/setup.mjs';
import { done, sleep, windowAway } from './lib.mjs';

const N = +(process.env.STILL_SHOWN_N || 1);
const PAINT_N = +(process.env.STILL_SHOWN_PAINT_N || 5);
// PAINT_OVER: the largest over-hold seen (paintAt less the answer's
// paint, 133.2 ms in 30 switches, 06:04 to 06:12 Dec 15), and one slow
// frame of the checks' Chrome (87 ms) more.
const PAINT_OVER = 220;
const held = () => js('slk.holding()');
const f1 = (x) => Math.round(x * 10) / 10;

// Each answer: where his keys are first (start), slk's answer (make),
// what shows it applied (ready, read in the page), and his key after it,
// with what shows it acted (did).
const DRAFT = 'slk saved this draft';
let drafts = 0;
const LANDED = '<article class="msg" id="c-8.0"><time class="time" title="Today">12:08<span class="ampm">PM</span></time><div class="main"><div class="who"><span class="name">Ana Ruiz</span></div><div class="body"><p>A message that just landed.</p></div></div></article>';
const answers = {
  'the answer to his own switch': {
    start: async () => {
      await sel(`m-${P}`);
      state.answer = (b) => b.type === 'open-conversation' && (Object.assign(state, { conv: 'C2', thread: false, view: '' }), state.outcomes.push([b.id, 'done']), s.push('channel-head', 'channel', 'channel-box', 'head', 'thread', 'box', 'outcomes', { by: b.id }), true);
    },
    make: () => page.click('#list .lrow[data-id="C2"]'),
    ready: `!!document.querySelector('#channel .msgs[data-thread="C2/"]')`,
    key: 'j',
  },
  'a message landing': {
    start: () => sel(`m-${P}`),
    make: () => { state.extra = { channel: LANDED }; s.push('channel'); },
    ready: `!!document.getElementById('c-8.0')`,
    key: 'j',
  },
  'a reaction': {
    start: () => sel(`m-${P}`),
    make: () => { state.eyes = true; s.push('channel'); },
    ready: `document.querySelector('[id="c-5.0"] .react')?.getAttribute('aria-pressed') === 'true'`,
    key: 'j',
  },
  'a draft slk saved into his box': {
    start: () => page.click('#box'),
    // Each try's draft is new: one slk saved before is no change.
    make: () => { state.draft = `${DRAFT} ${drafts}`; s.push('box'); },
    get ready() { return `document.getElementById('box').value === ${JSON.stringify(`${DRAFT} ${++drafts}`)}`; },
    // A key that types would leave a write slk never takes (the stub
    // acks none), and the box would show no draft of slk's after it.
    key: 'ArrowLeft',
    did: "(() => { const b = document.getElementById('box'); return b.selectionStart === b.value.length - 1; })()",
  },
};
const fresh = async (a) => {
  state.answer = null;
  Object.assign(state, { extra: null, eyes: false, draft: '' });
  await reset();
  s.push('box');
  await caughtUp();
  await a.start();
  await sleep(300);
};
const after = async () => {
  await page.endHold();
  state.answer = null;
  Object.assign(state, { extra: null, eyes: false, draft: '', conv: 'C1', thread: true });
};
// watch reads, in the page's task that applies the answer (a mutation
// observer's callback, run at the end of that task), the time and
// slk.seenPaint; window.__shown settles with what it read once the paint
// it owes is shown (at once when it owes none).
const watch = (ready) => js(`(() => {
  window.__shown = new Promise((r) => {
    const mo = new MutationObserver(() => {
      if (!(${ready})) return;
      mo.disconnect();
      const appliedAt = performance.now();
      const p = slk.seenPaint();
      const settle = () => { const now = performance.now(); r({ owed: !!p, appliedAt, settledAt: now, shownUntil: slk.shownUntil() }); };
      if (p) p.then(settle); else settle();
    });
    mo.observe(document, { childList: true, subtree: true, attributes: true, characterData: true });
  });
  return 0;
})()`);
// rawKey presses k straight over the protocol, at once (the cell judges
// it).
const rawKey = async (k) => {
  const d = k === 'ArrowLeft' ? { key: k, code: k, windowsVirtualKeyCode: 37 } : { key: k, code: `Key${k.toUpperCase()}`, windowsVirtualKeyCode: k.toUpperCase().charCodeAt(0) };
  await page.cdp('Input.dispatchKeyEvent', k.length === 1 ? { type: 'keyDown', ...d, text: k, unmodifiedText: k } : { type: 'rawKeyDown', ...d });
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...d });
};
// heard counts his keys that reached a listener after the page's own: a
// key the page holds goes no further.
const heard = () => js("(window.__heard ??= (addEventListener('keydown', (e) => e.isTrusted && window.__heard.push(e.timeStamp)), []), window.__heard.length)");
const tryOne = async (name, a, read) => {
  await fresh(a);
  const h0 = await heard();
  await watch(a.ready);
  await a.make();
  const r = await js(`Promise.race([${read}, new Promise((r) => setTimeout(() => r(null), 3000))])`);
  if (r) await rawKey(a.key);
  await sleep(100);
  const row = { name, ...(r || { never: true }), heard: (await heard()) > h0, held: await held(), did: a.did ? await js(a.did) : true };
  await after();
  return row;
};
const acted = (r) => !r.never && r.heard && !r.held && r.did;

// ---------- seenPaint ----------
{
  const rows = [];
  for (let i = 0; i < 4 * N; i++) {
    const [name, a] = Object.entries(answers)[i % 4];
    const r = await tryOne(name, a, 'window.__shown');
    rows.push({ ...r, ahead: r.never ? null : f1(r.shownUntil - r.settledAt), settled: r.never ? null : f1(r.settledAt - r.appliedAt) });
  }
  console.log('INFO seenPaint, each answer:', JSON.stringify(rows.map(({ name, owed, ahead, settled, heard: k, held: h, did }) => ({ name, owed, ahead, settled, heard: k, held: h, did }))));
  const bad = rows.filter((r) => !acted(r) || r.ahead > 0);
  check(`slk.seenPaint settles once the page's clock has reached what it waits for: in the same turn slk.shownUntil is not ahead, and a raw key at once acts, held nowhere (${rows.length} answers, ${rows.filter((r) => r.owed).length} of them owing a paint)`, rows.length === 4 * N && rows.some((r) => r.owed) && !bad.length, bad);
}

// ---------- seenPaint while the stamp is ahead ----------
// A paint's stamp (paintAt) is its presentation + shownSlack, so it can
// come while the page's clock is still short of it. A listener of the
// entries added after page.js's runs in the task that delivers them,
// after page.js's has stamped: where paintAt is new and ahead of the
// clock there, slk.seenPaint must give a promise that settles no
// earlier than paintAt. slk shows another thread and back (a move of
// slk's place, which stamps a paint; a reaction stamps none), at most
// AHEAD_TRIES times, until AHEAD_N such moments; with none, the test
// missed its moment. Stamps came ahead 2 times in 20 moves in a probe
// and 3 in 42 in a run; at 3 in 42, none in 100 moves comes about once
// in 1,400 runs.
const AHEAD_N = 3;
const AHEAD_TRIES = 100;
{
  await reset();
  await sel(`m-${P}`);
  await js(`(() => {
    window.__ahead = [];
    let last = paintAt;
    new PerformanceObserver(() => {
      if (paintAt === last) return;
      last = paintAt;
      const at = paintAt;
      const now = performance.now();
      if (paintDue || at <= now) return;
      const row = { ahead: Math.round((at - now) * 10) / 10, owed: false, settled: null };
      window.__ahead.push(row);
      const p = slk.seenPaint();
      if (!p) return;
      row.owed = true;
      p.then(() => { row.settled = Math.round((performance.now() - at) * 10) / 10; });
    }).observe({ type: 'element' });
    return 0;
  })()`);
  let tries = 0;
  for (; tries < AHEAD_TRIES && (await js('window.__ahead.length')) < AHEAD_N; tries++) {
    state.th = state.th === 'other' ? '' : 'other';
    s.push('head', 'thread', 'box', { by: '' });
    await caughtUp();
    await sleep(200);
    await page.endHold();
  }
  await sleep(100);
  const rows = await js('window.__ahead');
  console.log(`INFO seenPaint while the stamp is ahead: ${rows.length} moments in ${tries} moves:`, JSON.stringify(rows));
  const bad = rows.filter((r) => !r.owed || r.settled == null || r.settled < 0);
  check(`slk.seenPaint while a paint's stamp has come but the clock has not reached it: a promise that settles no earlier than the stamp (${rows.length} such moments in ${tries} moves of slk's place)`, rows.length > 0 && !bad.length, rows.length ? bad : `the test missed its moment: no stamp came ahead of the clock in ${tries} moves`);
  state.th = '';
  await after();
}

// ---------- shownUntil ----------
// Held from both sides against the page's own paintAt and quietUntil, read
// in the same turn: a hook ahead of them holds lib's inputs too long, one
// short of them lets an input go before the paint it waits for. paintAt
// takes its time from whenShown (static), whose times the markers cell
// below holds to the frame's.
{
  const rows = [];
  for (const [name, a] of Object.entries(answers)) {
    for (let i = 0; i < N; i++) {
      const r = await tryOne(name, a, `window.__shown.then(async (r) => {
        const at = Math.max(paintAt, r.appliedAt);
        while (performance.now() < at) await new Promise((t) => setTimeout(t, 1));
        return { at, shownUntil: slk.shownUntil(), paintAt, quietUntil, stamped: paintAt > r.appliedAt };
      })`);
      rows.push({ ...r, beyond: r.never ? null : f1(r.shownUntil - r.at), off: r.never ? null : f1(r.shownUntil - (r.stamped ? r.paintAt : Math.max(r.paintAt, r.quietUntil))) });
    }
  }
  console.log('INFO shownUntil, each answer:', JSON.stringify(rows.map(({ name, stamped, beyond, off, heard: k, held: h, did }) => ({ name, stamped, beyond, off, heard: k, held: h, did }))));
  const bad = rows.filter((r) => !acted(r) || r.beyond > 0 || r.off !== 0);
  check(`no ordinary answer of slk's starts a quiet: slk.shownUntil is the answer's paint stamp exactly, or, where it stamps none, the page's last stamp or quiet's end, earlier than the answer, and a raw key once the page's clock reaches it acts, held nowhere (${rows.length} answers, ${rows.filter((r) => r.stamped).length} of them stamped)`, rows.length === 4 * N && rows.some((r) => r.stamped) && !bad.length, bad);
}

// ---------- over-hold ----------
{
  await js(`(() => {
    window.__ps = {};
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.identifier.startsWith('switch-')) window.__ps[e.identifier] = e.presentationTime || e.renderTime; }).observe({ type: 'element', buffered: true });
    return 0;
  })()`);
  const a = answers['the answer to his own switch'];
  const rows = [];
  for (let i = 0; i < PAINT_N; i++) {
    const r = { try: i + 1 };
    try {
      await fresh(a);
      const n = `switch-${i}`;
      await js(`(() => { const mo = new MutationObserver(() => { const p = document.querySelector('#channel .msgs[data-thread="C2/"] p'); if (p) { p.setAttribute('elementtiming', ${JSON.stringify(n)}); mo.disconnect(); } }); mo.observe(document, { childList: true, subtree: true }); return 0; })()`);
      const row = await js(`(() => { const b = document.querySelector('#list .lrow[data-id="C1"]').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
      // A press is first taken once the paint is no longer owed (the
      // stamp came) and its time is at the stamp or later.
      await js(`(window.__taken = new Promise((r) => { const end = performance.now() + 5000; let owed = false; const t = () => { if (paintDue) owed = true; if (owed && !paintDue) r(Math.max(paintAt, performance.now())); else if (performance.now() > end) r(null); else setTimeout(t, 1); }; t(); }), 0)`);
      await a.make();
      const shown = (await until(() => js(`window.__ps[${JSON.stringify(n)}] != null`), 3000)) ? await js(`window.__ps[${JSON.stringify(n)}]`) : null;
      if (shown == null) throw new Error('no element timing for the answer');
      const taken = await js('window.__taken');
      if (taken == null) throw new Error('the paint was never owed, or never shown');
      r.over = f1(taken - shown);
      const p0 = s.posts.length;
      await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: row.x, y: row.y });
      for (;;) {
        const left = shown + PAINT_OVER - (await js('performance.now()'));
        if (left <= 0) break;
        if (left > 25) await sleep(left - 20);
      }
      page.refusedPress('still-shown: a press on a list row that did not move, the paint + PAINT_OVER after his own switch');
      await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: row.x, y: row.y, button: 'left', clickCount: 1 });
      await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: row.x, y: row.y, button: 'left', clickCount: 1 });
      await sleep(150);
      r.held = await held();
      r.asked = s.posts.slice(p0).some((p) => p.type === 'open-conversation' && p.channel === 'C1');
    } catch (e) {
      r.error = String(e).slice(0, 200);
    }
    rows.push(r);
    await after();
  }
  const over = rows.filter((r) => r.over != null).map((r) => r.over).sort((x, y) => x - y);
  console.log(`INFO the paint clock's over-hold (the later of paintAt and the stamp's coming, less the answer's paint), ms: ${over.join(' ')}`);
  console.log('INFO the paint clock, each switch:', JSON.stringify(rows));
  const bad = rows.filter((r) => r.error || r.held || !r.asked);
  check(`after the answer to his own switch, a press on a control that did not move is first taken at the paint stamp, never before the paint and by the paint + ${PAINT_OVER} ms, and a press then acts (${over.length} of ${PAINT_N} switches timed)`, over.length >= PAINT_N * 0.8 && over[0] >= 0 && over[over.length - 1] <= PAINT_OVER && !bad.length, { over, bad });
}

// ---------- The markers ----------
// whenShown's markers (page.js): BURST changes, each a line of its own
// (element timing) in a task of its own, about four to a frame, each
// calling whenShown; once on the page in front, once on the page behind
// another tab. Every stamp comes; none is before the presentation of its
// line, nor more than shownSlack and the 4 ms grain after it; the
// markers in the page are never more than the bound (in front, one for
// each change still waiting for its stamp and the new one; behind, one
// for all); and none is left once the entries came. Then a marker that
// never paints (taken out in the task that put it in): its stamp comes
// by the next change's, from a newer marker, never before its own line's
// presentation.
const BURST = 40;
const GRAIN = 4; // ms: Chrome gives presentationTime in whole 4 ms
await js(`(() => {
  window.__ml = {};
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.identifier.startsWith('ml-')) window.__ml[e.identifier] = e.presentationTime || e.renderTime; }).observe({ type: 'element', buffered: true });
  const box = document.createElement('div');
  box.id = 'ml-box';
  Object.assign(box.style, { position: 'fixed', right: '0px', bottom: '0px', width: '400px', height: '60px', pointerEvents: 'none', font: '10px/12px sans-serif', color: 'rgb(128,128,128)' });
  document.body.append(box);
  const line = (name, i) => {
    const p = document.createElement('p');
    p.setAttribute('elementtiming', name);
    p.textContent = name;
    Object.assign(p.style, { position: 'absolute', margin: '0', left: (i % 10) * 40 + 'px', top: Math.floor(i / 10) * 12 + 'px' });
    box.append(p);
  };
  // burst makes the changes: each in a task of a message channel, but on
  // the page in front every fourth in a frame's callbacks (the frame that
  // paints it), the next in a task after that frame. It says the most of
  // its markers (the newest in the page after each call) the page held at
  // once, and any change where they were more than the changes still
  // waiting for a stamp and the new one.
  window.__burst = (tag, n) => new Promise((done) => {
    const c = new MessageChannel();
    let i = 0;
    let most = 0;
    const over = [];
    const ours = new Set();
    window.__ms = {};
    const step = () => {
      const name = 'ml-' + tag + '-' + i;
      const waiting = Array.from({ length: i }, (_, j) => 'ml-' + tag + '-' + j).filter((k) => !(k in window.__ms)).length;
      line(name, i);
      whenShown((t) => { window.__ms[name] = t; });
      ours.add([...document.querySelectorAll('.shown-mark')].pop());
      const marks = [...ours].filter((m) => m.isConnected).length;
      most = Math.max(most, marks);
      if (marks > waiting + 1) over.push({ change: i, marks, waiting });
      if (++i >= n) return done({ most, over, hidden: document.visibilityState === 'hidden' });
      if (i % 4 || document.visibilityState === 'hidden') c.port2.postMessage(0);
      else requestAnimationFrame(step);
    };
    c.port1.onmessage = step;
    c.port2.postMessage(0);
  });
  return 0;
})()`);
const burstRows = async (tag) => {
  await until(() => js(`Object.keys(window.__ms).length >= ${BURST} && Object.keys(window.__ml).filter((k) => k.startsWith('ml-${tag}-')).length >= ${BURST}`), 5000);
  return js(`Object.keys(window.__ms).map((k) => ({ name: k, stamp: window.__ms[k], shown: window.__ml[k] ?? null }))`);
};
{
  const out = {};
  await until(() => js("document.querySelectorAll('.shown-mark').length === 0"), 3000);
  const front = await js(`window.__burst('front', ${BURST})`);
  out.front = { most: front.most, over: front.over, rows: await burstRows('front') };
  let behind = null;
  for (let tries = 0; tries < 3 && !behind?.hidden; tries++) {
    await until(() => js("document.querySelectorAll('.shown-mark').length === 0"), 3000);
    try {
      behind = (await windowAway(page, js, () => js(`window.__burst('behind-${tries}', ${BURST})`))).seen;
    } catch (e) {
      behind = { hidden: false, error: String(e).slice(0, 200) };
      console.log('INFO the markers: a try behind another tab missed its moment:', behind.error);
    }
    if (behind.hidden) out.behind = { most: behind.most, rows: await burstRows(`behind-${tries}`) };
  }
  await sleep(500);
  out.left = await js("document.querySelectorAll('.shown-mark').length");
  const slack = await js('shownSlack');
  const judge = (rows) => rows.filter((r) => r.stamp == null || r.shown == null || r.stamp - slack < r.shown || r.stamp - slack > r.shown + GRAIN).map((r) => ({ ...r, gap: r.stamp == null || r.shown == null ? null : f1(r.stamp - r.shown) }));
  const bad = { front: out.front ? judge(out.front.rows) : 'none', behind: out.behind ? judge(out.behind.rows) : 'the page was never behind another tab' };
  console.log('INFO the markers:', JSON.stringify({ frontMost: out.front?.most, behindMost: out.behind?.most, left: out.left, frontGaps: out.front?.rows.map((r) => f1(r.stamp - r.shown)), behindGaps: out.behind?.rows.map((r) => f1(r.stamp - r.shown)) }));
  check(`whenShown's markers: ${BURST} changes in tasks of their own and in frames' callbacks, on the page in front and behind another tab: every stamp comes, at its line's presentation + shownSlack (within the ${GRAIN} ms grain); in front never more markers than the changes still waiting and the new one, behind one for all; none is left`, Array.isArray(bad.front) && !bad.front.length && Array.isArray(bad.behind) && !bad.behind.length && out.behind.most <= 1 && !out.front.over.length && out.left === 0, { ...bad, frontMost: out.front?.most, frontOver: out.front?.over, behindMost: out.behind?.most, left: out.left });

  // A marker that never paints: a change, its marker taken out in the
  // same task; a frame later another change, with a marker of its own.
  const r = await js(`new Promise((done) => {
    const box = document.getElementById('ml-box');
    const got = {};
    const change = (name) => {
      const p = document.createElement('p');
      p.setAttribute('elementtiming', name);
      p.textContent = name;
      Object.assign(p.style, { position: 'absolute', margin: '0', left: '0px', top: '48px' });
      box.append(p);
      whenShown((t) => { got[name] = t; });
    };
    setTimeout(() => {
      change('ml-gone-0');
      [...document.querySelectorAll('.shown-mark')].pop().remove();
      requestAnimationFrame(() => setTimeout(() => change('ml-gone-1'), 0));
    }, 0);
    const end = performance.now() + 3000;
    const wait = () => (Object.keys(got).length === 2 || performance.now() > end ? done(got) : setTimeout(wait, 20));
    wait();
  })`);
  await until(() => js("window.__ml['ml-gone-0'] != null"), 3000);
  const gone = { stamp: r['ml-gone-0'] ?? null, next: r['ml-gone-1'] ?? null, shown: await js("window.__ml['ml-gone-0'] ?? null") };
  console.log('INFO a marker that never paints:', JSON.stringify(gone));
  check("a marker that never paints: its change's stamp comes by the next change's, never before its own line's presentation + shownSlack", gone.stamp != null && gone.next != null && gone.stamp <= gone.next && gone.shown != null && gone.stamp - slack >= gone.shown, gone);
}

// ---------- A control shown again in place ----------
// A button in view longer than the still time, hidden (display: none)
// while the page measures, then shown again where it was: it came now,
// as one drawn anew does (page.js, measure). A press at once is refused
// and its click never runs; one after the still time acts. Its times are
// read on the page's clock, from the moment it showed again (since, sent):
// the still time left is all of it but what passed since then, however
// long this check's round trips took, and a round whose press went out
// past the still time (the machine busy) runs again.
{
  const shownAgain = async (waitMs) => {
    // As the reader's own acts (a key that shows a panel), so no hold
    // of a change outside them comes first.
    await page.asReader("(() => { document.getElementById('probe-again')?.remove(); const b = document.createElement('button'); b.id = 'probe-again'; b.type = 'button'; b.textContent = 'Again'; b.style.cssText = 'position:fixed;left:700px;top:420px;width:120px;height:40px;z-index:99'; b.addEventListener('click', () => (window.__againClicks = (window.__againClicks || 0) + 1)); document.body.append(b); window.__againClicks = 0; return 0; })()");
    await sleep(700);
    await page.asReader("(document.getElementById('probe-again').style.display = 'none', 0)");
    await sleep(200);
    await page.asReader("(document.getElementById('probe-again').style.display = '', window.__againAt = performance.now(), 0)");
    await sleep(50);
    const [waits, since] = await js('[slk.clickWaits(760, 440), performance.now() - window.__againAt]');
    await js("(document.querySelectorAll('#keyline .toast').forEach((t) => (t.hidden = true)), 0)");
    await sleep(waitMs);
    if (waitMs < 400) page.refusedPress('a press on a control shown again in place, inside the still time');
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 760, y: 440 });
    await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: 760, y: 440, button: 'left', clickCount: 1 });
    // The press reached the page before this read.
    const sent = await js('performance.now() - window.__againAt');
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 760, y: 440, button: 'left', clickCount: 1 });
    await sleep(200);
    const r = { waitMs, waits, since, sent, clicks: await js('window.__againClicks'), toast: await js("[...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.textContent).join('|')") };
    await page.asReader("(document.getElementById('probe-again')?.remove(), 0)");
    await page.endHold();
    return r;
  };
  let soon;
  for (let tries = 0; tries < 3 && !(soon?.sent < 380); tries++) soon = await shownAgain(0);
  check('a button hidden and shown again in place, pressed at once: refused ("The page moved. Click again."), its click does not run', soon.sent < 380 && soon.waits > 0 && soon.waits >= 400 - soon.since - 1 && soon.clicks === 0 && /The page moved/.test(soon.toast), soon);
  const later = await shownAgain(600);
  check('the same, pressed after the still time: its click runs', later.clicks === 1, later);
}

// ---------- A browser with no element timing ----------
// Where 'element' entries are not to be had, whenShown keeps three frames
// deep and shownSlack (page.js): the page loads again without them, puts
// no marker in, and its stamps still come, so every answer is still
// taken.
{
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', {
    source: `Object.defineProperty(PerformanceObserver, 'supportedEntryTypes', { value: Object.freeze(PerformanceObserver.supportedEntryTypes.filter((t) => t !== 'element')) });
      new MutationObserver((l) => { if (l.some((m) => [...m.addedNodes].some((n) => n.classList?.contains('shown-mark')))) window.__marked = true; }).observe(document, { childList: true, subtree: true });`,
  });
  await page.cdp('Page.reload', {});
  await sleep(300);
  await until(() => js('typeof slk !== "undefined" && !!slk.chosen()').catch(() => false), 5000);
  await sleep(150);
  const rows = [];
  for (let i = 0; i < 4 * N; i++) {
    const [name, a] = Object.entries(answers)[i % 4];
    const r = await tryOne(name, a, 'window.__shown');
    rows.push({ ...r, ahead: r.never ? null : f1(r.shownUntil - r.settledAt) });
  }
  const marked = await js('!!window.__marked');
  console.log('INFO with no element timing, each answer:', JSON.stringify(rows.map(({ name, owed, ahead, heard: k, held: h, did }) => ({ name, owed, ahead, heard: k, held: h, did }))));
  const bad = rows.filter((r) => !acted(r) || r.ahead > 0);
  check(`in a browser with no element timing, the page puts no marker in and its stamps come by frames: slk.seenPaint settles, slk.shownUntil is not ahead, and a raw key at once acts (${rows.length} answers, ${rows.filter((r) => r.owed).length} owing a paint)`, !marked && rows.some((r) => r.owed) && !bad.length, { marked, bad });
}
done();
